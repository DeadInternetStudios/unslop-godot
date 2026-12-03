// Running rules over a project: annotate each script once, hand every rule a
// context, collect findings, drop the ones the user suppressed.

import { annotateFile } from '../analysis/infer.mjs';
import { Resolver } from '../analysis/resolver.mjs';
import { checkIgnore, CONFIG_NAME } from '../project/unslop-config.mjs';
import { allRules, idMatches } from '../rules/registry.mjs';
import { printable } from '../util/printable.mjs';
import { indexFile } from './index.mjs';
import { parseSuppressions } from './suppress.mjs';

const SEVERITY_ORDER = { error: 0, warning: 1, advisory: 2 };
const CONFIDENCE_ORDER = { high: 0, medium: 1, context: 2, judgment: 3 };

class FileContext {
  constructor(scan, file) {
    this.scan = scan;
    this.file = file;
    this.project = scan.project;
    this.facts = scan.project.facts;
    this.resolver = scan.resolver;
    this.model = file.model ?? null;
    this.ast = file.ast ?? null;
    this.target = scan.project.facts.target;
  }

  /** Nodes of a script by parent, function and class (scripts only). */
  get index() {
    return (this._index ??= indexFile(this.file));
  }

  nodes(type) {
    return this.index.byType.get(type) ?? [];
  }

  /** Every string, StringName and NodePath value in the file: `has_method("x")` guards a later `obj.x()`. */
  get literals() {
    if (!this._literals) {
      this._literals = new Set();
      for (const n of this.nodes('Literal')) {
        if (n.kind === 'string' || n.kind === 'stringname' || n.kind === 'nodepath') this._literals.add(n.value);
      }
    }
    return this._literals;
  }

  /** Source text of a node or {s, e} range. */
  text(range) {
    return this.file.src.slice(range.s, range.e);
  }

  /**
   * Record a finding. Give `node` (any AST node or token with s/e) or explicit `s`/`e`.
   * `fix` is { tier?, note?, edits?: [{ s, e, text }] }. `evidence` replaces the line of the file that is shown under the finding:
   * a file that is no text has no line worth showing.
   */
  report(rule, data) {
    const s = data.s ?? data.node?.s ?? 0;
    const e = data.e ?? data.node?.e ?? s;
    const start = this.file.position(s);
    const end = this.file.position(Math.max(s, e));
    const finding = {
      id: rule.id,
      family: rule.family,
      title: rule.title,
      severity: data.severity ?? rule.severity,
      confidence: data.confidence ?? rule.confidence,
      file: this.file.rel,
      line: start.line,
      col: start.col,
      endLine: end.line,
      endCol: end.col,
      evidence: data.evidence ?? printable(this.file.lineText(start.line).trim().slice(0, 200)), // a line of the file, which may hold what a terminal would obey
      message: printable(data.message),
      why: data.why ?? rule.why,
      fix: null,
      target: this.target.label,
    };
    if (data.fix) {
      const tier = data.fix.tier ?? rule.tier;
      finding.fix = { tier, note: data.fix.note == null ? null : printable(data.fix.note) };
      // An advisory is a note to read, not a change to make: it carries the advice and no patch, so no count and no fixer treats it as work.
      if (data.fix.edits?.length && finding.severity !== 'advisory') {
        finding.fix.edits = data.fix.edits.map((ed) => ({ start: ed.s, end: ed.e, text: ed.text }));
        finding.fix.fileHash = this.file.hash;
      }
    } else if (rule.tier !== 'none') {
      finding.fix = { tier: data.tier ?? (rule.tier === 'auto' ? 'review' : rule.tier), note: null };
    }
    Object.defineProperty(finding, 'range', { value: [s, Math.max(s, e)], enumerable: false });
    if (data.facts) finding.facts = data.facts;
    if (data.docs) finding.docs = data.docs;
    this.scan.add(this.file, finding);
    return finding;
  }
}

export class Scan {
  constructor(project, options = {}) {
    this.project = project;
    this.options = options;
    checkIgnore(project.userConfig, allRules());
    this.config = options.all ? null : project.userConfig; // `all` sets the project's .unslop.toml filters aside
    this.wanted = options.files ? new Set(options.files) : null;
    this.minConfidence = options.minConfidence ?? this.config?.minConfidence ?? null;
    this.resolver = new Resolver(project);
    this.findings = [];
    this.internalErrors = [];
    this.suppressed = [];
    this.unusedSuppressions = [];
    this._seen = new Set();
    this._suppress = new Map();
    this._contexts = new Map();
    this._memo = new Map();
  }

  /** Compute something once per scan and let every rule share it. */
  memo(key, make) {
    if (!this._memo.has(key)) this._memo.set(key, make());
    return this._memo.get(key);
  }

  /** The context a rule reports through for `file`, one per file. Project rules use it to point at any file. */
  context(file) {
    let ctx = this._contexts.get(file);
    if (!ctx) this._contexts.set(file, (ctx = new FileContext(this, file)));
    return ctx;
  }

  /** True for a file that `.unslop.toml` leaves out, unless a person named it. */
  excluded(rel) {
    return !!this.config?.pathsExclude.length && !this.wanted?.has(rel) && this.config.excluded(rel);
  }

  add(file, finding) {
    if (this.excluded(file.rel)) return;
    const key = `${finding.id}|${finding.file}|${finding.line}|${finding.col}|${finding.message}`;
    if (this._seen.has(key)) return;
    this._seen.add(key);
    let sup = this._suppress.get(file);
    if (!sup) this._suppress.set(file, (sup = parseSuppressions(file)));
    const hit = sup.match(finding.id, finding.line);
    if (hit) {
      this.suppressed.push({ ...finding, suppressedBy: hit });
      return;
    }
    this.findings.push(finding);
  }

  /**
   * One spot, one explanation. A001 is the catch-all: any other finding on the same range
   * replaces it. Other rules name what they replace with `supersedes: ['A002']`; a rule that
   * speaks for a spot hides the more general findings there.
   */
  dropSuperseded() {
    const dominators = new Map(); // victim id -> ids that replace it
    for (const rule of allRules()) {
      for (const victim of rule.supersedes ?? []) {
        if (!dominators.has(victim)) dominators.set(victim, new Set());
        dominators.get(victim).add(rule.id);
      }
    }
    const yields = new Map(); // id -> ids it gives way to when they speak for the same spot
    for (const rule of allRules()) if (rule.yieldsTo?.length) yields.set(rule.id, new Set(rule.yieldsTo));
    const byFile = new Map();
    for (const f of this.findings) {
      if (!byFile.has(f.file)) byFile.set(f.file, []);
      byFile.get(f.file).push({ id: f.id, range: f.range });
    }
    const overlaps = ([s, e], [s2, e2]) => s < Math.max(e2, s2 + 1) && s2 < Math.max(e, s + 1);
    const replaced = (f) => {
      const others = (byFile.get(f.file) ?? []).filter((g) => g.id !== f.id);
      const by = dominators.get(f.id);
      const gives = yields.get(f.id);
      if (gives && others.some((g) => gives.has(g.id) && overlaps(f.range, g.range))) return true;
      if (f.id === 'A001') return others.some((g) => overlaps(f.range, g.range));
      return !!by && others.some((g) => by.has(g.id) && overlaps(f.range, g.range));
    };
    this.findings = this.findings.filter((f) => !replaced(f));
  }

  selectRules() {
    const { only } = this.options;
    const skip = [...(this.options.skip ?? []), ...(this.config?.ignore ?? [])];
    return allRules().filter((r) => {
      if (only?.length && !only.some((p) => idMatches(p, r.id))) return false;
      if (skip.length && skip.some((p) => idMatches(p, r.id))) return false;
      if (r.needsProject && this.project.loose) return false; // it reads project.godot or files a pasted script does not bring
      if (r.needsConfig && this.project.config.refusal) return false; // Godot cannot load the settings it reads: P005 says so, and a gap in them is no mistake of the code
      return true;
    });
  }

  run() {
    const rules = this.selectRules();
    const fileRules = rules.filter((r) => typeof r.check === 'function');
    const sceneRules = rules.filter((r) => typeof r.checkScene === 'function');
    const shaderRules = rules.filter((r) => typeof r.checkShader === 'function');
    const projectRules = rules.filter((r) => typeof r.checkProject === 'function');
    const { wanted } = this;
    let files = this.project.ownScripts();
    if (wanted) files = files.filter((f) => wanted.has(f.rel));
    const skipped = new Set();
    const kept = (file) => {
      if (!this.excluded(file.rel)) return true;
      skipped.add(file.rel);
      return false;
    };
    files = files.filter(kept);
    const started = Date.now();
    for (const file of files) {
      try {
        annotateFile(file, this.resolver);
      } catch (err) {
        this.internalErrors.push({ rule: 'annotate', file: file.rel, message: err.message, stack: err.stack });
      }
      const ctx = this.context(file);
      for (const rule of fileRules) {
        try {
          rule.check(ctx, rule);
        } catch (err) {
          this.internalErrors.push({ rule: rule.id, file: file.rel, message: err.message, stack: err.stack });
        }
      }
    }
    let scenes = [];
    if (sceneRules.length) {
      scenes = this.project.ownScenes();
      if (wanted) scenes = scenes.filter((f) => wanted.has(f.rel));
      scenes = scenes.filter(kept);
      for (const scene of scenes) {
        const ctx = this.context(scene);
        for (const rule of sceneRules) {
          try {
            rule.checkScene(ctx, rule);
          } catch (err) {
            this.internalErrors.push({ rule: rule.id, file: scene.rel, message: err.message, stack: err.stack });
          }
        }
      }
    }
    let shaders = [];
    if (shaderRules.length) {
      shaders = this.project.ownShaders();
      if (wanted) shaders = shaders.filter((f) => wanted.has(f.rel));
      shaders = shaders.filter(kept);
      for (const shader of shaders) {
        const ctx = this.context(shader);
        for (const rule of shaderRules) {
          try {
            rule.checkShader(ctx, rule);
          } catch (err) {
            this.internalErrors.push({ rule: rule.id, file: shader.rel, message: err.message, stack: err.stack });
          }
        }
      }
    }
    for (const rule of projectRules) {
      try {
        rule.checkProject(this, rule, files);
      } catch (err) {
        this.internalErrors.push({ rule: rule.id, file: null, message: err.message, stack: err.stack });
      }
    }
    this.dropSuperseded();
    // `files` says where findings are wanted. A rule that reads the whole project (the main scene, the connections of a scene) can find a
    // problem in another file, and that one is no part of what was asked for: a count of "1 script" must not list three files.
    // `spill` keeps them, for the hook that tells them apart from the edit.
    if (wanted && !this.options.spill) this.findings = this.findings.filter((f) => wanted.has(f.file));
    let hidden = 0;
    if (this.minConfidence) {
      const limit = CONFIDENCE_ORDER[this.minConfidence];
      const shown = this.findings.filter((f) => CONFIDENCE_ORDER[f.confidence] <= limit);
      hidden = this.findings.length - shown.length;
      this.findings = shown;
    }
    this.findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.col - b.col || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id.localeCompare(b.id));
    for (const [file, sup] of this._suppress) {
      for (const unused of sup.unused()) this.unusedSuppressions.push({ file: file.rel, ...unused });
    }
    return {
      findings: this.findings,
      suppressed: this.suppressed,
      unusedSuppressions: this.unusedSuppressions,
      internalErrors: this.internalErrors,
      stats: { files: files.length, scenes: scenes.length, shaders: shaders.length, ...this.project.foreignFiles, symlinks: this.project.symlinks, unreadable: unreadable(files), rules: rules.length, ms: Date.now() - started, excluded: skipped.size, hidden, minConfidence: this.minConfidence, config: this.config ? { file: CONFIG_NAME, ignore: this.config.ignore, paths_exclude: this.config.pathsExclude } : null },
    };
  }
}

/** The scripts the parser could not read in full, each with the first thing it stopped at. What it cannot read, no rule sees. */
function unreadable(files) {
  return files.flatMap((file) => {
    const [first] = [...(file.ast.errors ?? []), ...(file.ast.lexErrors ?? [])].sort((a, b) => a.line - b.line);
    return first ? [{ file: file.rel, line: first.line, message: first.message }] : [];
  });
}

export function scanProject(project, options = {}) {
  return new Scan(project, options).run();
}

export { FileContext };
