#!/usr/bin/env node
// Builds the rule catalog from the rules themselves and their fixtures, so the text a
// reader sees can never drift from what the scanner does:
//
//   skills/unslop-godot/references/slop-catalog.md   every rule: what, why, an example and its fix
//   skills/unslop-godot/facts/examples.json          the same examples for `unslop-godot explain`
//
// Usage: node tools/build-catalog.mjs [--check]
// `--check` writes nothing and exits 1 when either file is out of date (the test suite does this).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverRuleFixtures, loadFixture, withProject } from '../tests/harness.mjs';
import { scanProject } from '../skills/unslop-godot/scripts/lib/engine/scan.mjs';
import { unifiedHunks } from '../skills/unslop-godot/scripts/lib/fix/diff.mjs';
import { allRules } from '../skills/unslop-godot/scripts/lib/rules/registry.mjs';
import '../skills/unslop-godot/scripts/lib/rules/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const FIXTURES = join(ROOT, 'tests', 'fixtures', 'rules');
export const CATALOG_PATH = join(ROOT, 'skills', 'unslop-godot', 'references', 'slop-catalog.md');
export const EXAMPLES_PATH = join(ROOT, 'skills', 'unslop-godot', 'facts', 'examples.json');

export const FAMILIES = {
  V: 'Version drift: code for another Godot version',
  A: 'API hallucination and language bleed: names and calls Godot does not have',
  T: 'Typing and parse traps: code the engine refuses to compile',
  R: 'Runtime traps: compiles, then fails or misbehaves when it runs',
  D: 'Delta and time: movement that depends on the frame rate',
  S: 'Structure: advice for a person to weigh',
  F: 'Files and scenes',
  P: 'Project configuration',
  H: 'Shaders',
  K: 'Saving and loading',
  I: 'Input',
  L: 'Lifecycle and pausing',
  U: 'User interface',
  G: 'Graphics and audio',
  N: 'Navigation',
  Y: 'Physics',
};

const CONTEXT = 1;

function lineWindow(text, line) {
  const lines = text.split('\n');
  const from = Math.max(0, line - 1 - CONTEXT);
  const to = Math.min(lines.length, line + CONTEXT);
  const out = lines.slice(from, to);
  while (out.length && out[0].trim() === '') out.shift();
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  return out;
}

/** A scene or resource block: its `[node ...]` line and the property lines under it. */
function blockWindow(text, line) {
  const lines = text.split('\n');
  let end = line;
  while (end < lines.length && lines[end].trim() !== '' && !lines[end].startsWith('[') && end - line < 8) end++;
  return lines.slice(line - 1, end);
}

/**
 * The change the fixer made at `line` of `before`, as the lines it removed and the lines it wrote.
 * `span` more lines below `line` count too: a fix to a scene node adds its property at the end of the block.
 */
function changeAt(before, after, line, span = 0) {
  const hunk = unifiedHunks(before, after, { context: 0 }).find((h) => {
    // A pure insertion goes in before old line `oldStart`.
    if (h.oldCount === 0) return line < h.oldStart && h.oldStart <= line + span + 1;
    return h.oldStart <= line + span && line <= h.oldStart + h.oldCount - 1;
  });
  if (!hunk) return null;
  const removed = hunk.lines.filter((l) => l.t === '-').map((l) => l.text);
  const added = hunk.lines.filter((l) => l.t === '+').map((l) => l.text);
  // Neighbouring lines that were all changed form one hunk; show the pair for this line only.
  if (removed.length === added.length && removed.length > 1) {
    const i = Math.min(Math.max(line - hunk.oldStart, 0), removed.length - 1);
    return { before: [removed[i]], after: [added[i]] };
  }
  return { before: removed.slice(0, 6), after: added.slice(0, 6) };
}

/** One example for a rule: a few lines that trip it, what the scanner says, and what the fixer makes of them. */
function exampleFor(id, items) {
  const candidates = [...items.bad];
  // A fixture with a fix tells the better story, an automatic one the best, so they go first.
  const hasFix = (b) => items.fixed.some((f) => f.bad === b.path);
  const hasAutoFix = (b) => items.fixed.some((f) => f.bad === b.path && f.tiers.length === 1);
  const rank = (b) => (hasAutoFix(b) ? 2 : hasFix(b) ? 1 : 0);
  candidates.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
  for (const bad of candidates) {
    const fx = loadFixture(bad.path);
    const marks = fx.expected.filter((m) => m.id === id);
    if (!marks.length) continue;
    // The automatic fix first, then the one that needs a look.
    const fixed = items.fixed.filter((f) => f.bad === bad.path).sort((a, b) => a.tiers.length - b.tiers.length)
      .map((f) => ({ tier: f.tiers.length === 1 ? 'auto' : 'review', dir: f.dir, after: f.dir ? loadFixture(f.path).files : loadFixture(f.path).files[basename(f.path)] }));
    let mark = marks[0];
    let fix = null;
    const isScene = (file) => /\.(tscn|tres)$/.test(file);
    const span = (m) => (isScene(m.file) ? blockWindow(fx.files[m.file], m.line).length - 1 : 0);
    search: for (const f of fixed) {
      for (const m of marks) {
        const change = changeAt(fx.files[m.file], f.dir ? f.after[m.file] : f.after, m.line, span(m));
        if (change) { mark = m; fix = { tier: f.tier, ...change }; break search; }
      }
    }
    const text = fx.files[mark.file];
    const result = withProject(fx.files, (project) => scanProject(project, {}));
    const finding = result.findings.find((f) => f.id === id && f.file === mark.file && f.line === mark.line);
    if (!fix && finding?.fix?.note) fix = { tier: finding.fix.tier, before: [], after: [], note: finding.fix.note };
    return { file: mark.file, line: mark.line, code: isScene(mark.file) ? blockWindow(text, mark.line) : lineWindow(text, mark.line), message: finding?.message ?? null, docs: finding?.docs ?? [], fix };
  }
  return null;
}

export function buildExamples() {
  const fixtures = discoverRuleFixtures(FIXTURES);
  const rules = {};
  for (const rule of allRules()) {
    const items = fixtures.get(rule.id);
    rules[rule.id] = items ? exampleFor(rule.id, items) : null;
  }
  return { schema: 1, generator: 'tools/build-catalog.mjs', rules };
}

const fence = (lines, lang = 'gdscript') => `\`\`\`${lang}\n${lines.join('\n')}\n\`\`\``;

/** The syntax a code block is highlighted as, from the file the example came from. */
function languageOf(file) {
  if (/\.gdshader(inc)?$/.test(file)) return 'glsl';
  if (/\.(tscn|tres|godot|cfg)$/.test(file)) return 'ini';
  return 'gdscript';
}

const TIER_WORD = {
  auto: 'automatic: `fix` applies it, and it keeps what the code does',
  review: 'review: a fix exists, and it changes what the code does, so read it first',
  manual: 'manual: it needs a decision, so the finding only describes the fix',
};

export function buildCatalog(examples = buildExamples()) {
  const rules = allRules().slice().sort((a, b) => a.id.localeCompare(b.id));
  const lines = [];
  lines.push('# Slop catalog', '');
  lines.push('Every rule `unslop-godot` has, in the order of its ID. This file is generated by `node tools/build-catalog.mjs` from the rules and their test fixtures: do not edit it by hand.', '');
  lines.push(`${rules.length} rules. Run \`unslop-godot explain <ID>\` for one of them, or \`unslop-godot rules\` for the list.`, '');
  lines.push('| Rule | Severity | Fix | What it catches |', '|---|---|---|---|');
  for (const r of rules) lines.push(`| [${r.id}](#${r.id.toLowerCase()}) | ${r.severity} | ${r.tier} | ${r.title.replace(/\|/g, '\\|')} |`);
  lines.push('');
  let family = null;
  for (const r of rules) {
    if (r.family !== family) {
      family = r.family;
      lines.push(`## ${family}: ${FAMILIES[family] ?? family}`, '');
    }
    lines.push(`### ${r.id}`, '');
    lines.push(`**${r.title}**`, '');
    lines.push(`Severity ${r.severity}, confidence ${r.confidence}, fix tier ${TIER_WORD[r.tier] ?? r.tier}.`, '');
    lines.push(r.summary, '');
    lines.push(`**Why it breaks.** ${r.why}`, '');
    const ex = examples.rules[r.id];
    if (ex) {
      lines.push('**Example.**', '', fence(ex.code, languageOf(ex.file)), '');
      if (ex.message) lines.push(`The scanner says: ${ex.message}`, '');
      if (ex.fix?.before?.length || ex.fix?.after?.length) {
        lines.push(`The ${ex.fix.tier === 'auto' ? 'automatic' : 'review-tier'} fix:`, '');
        lines.push(fence([...ex.fix.before.map((l) => `-${l}`), ...ex.fix.after.map((l) => `+${l}`)], 'diff'), '');
      } else if (ex.fix?.note) {
        lines.push(`The fix: ${ex.fix.note}`, '');
      }
      if (ex.docs?.length) lines.push(`Docs: ${ex.docs.join(' ')}`, '');
    }
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function render() {
  const examples = buildExamples();
  return { catalog: buildCatalog(examples), examples: `${JSON.stringify(examples, null, 2)}\n` };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { catalog, examples } = render();
  const check = process.argv.includes('--check');
  const files = [[CATALOG_PATH, catalog], [EXAMPLES_PATH, examples]];
  const stale = files.filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text);
  if (check) {
    for (const [path] of stale) process.stderr.write(`out of date: ${path}\nrun: node tools/build-catalog.mjs\n`);
    process.exitCode = stale.length ? 1 : 0;
  } else {
    for (const [path, text] of files) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
      process.stdout.write(`wrote ${path}\n`);
    }
  }
}
