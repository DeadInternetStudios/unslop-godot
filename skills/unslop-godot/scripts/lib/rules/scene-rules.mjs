// Rules about what scene files, resources and project.godot say: the file format, the
// node tree, the files a scene points at, editor signal connections and the main scene.
// They read the parsed text of those files; none of them needs the engine.

import { nodePathOf } from '../project/scene.mjs';
import { handlerFor, nearest, strongMatch } from '../util/distance.mjs';
import { defineRule } from './registry.mjs';
import { loadRenames, replacementExists } from './renames-data.mjs';
import { backtick, joinList } from './util.mjs';

const fileName = (res) => res.slice(res.lastIndexOf('/') + 1);

// ---- V008: Godot 3 class names in a scene -----------------------------------------------------
//
// The header `format=2` is not the signal: the official 4.x demo projects still carry it on files
// that Godot 4 loads without a word, because Godot 4 reads the older format. A Godot 3 *class name*
// is. Measured on 4.2.2 and 4.7.2 (docs/phase0.md): 69 of the 200 renamed classes still load,
// because the engine registers an alias for them (KinematicBody2D becomes a CharacterBody2D
// without a message); a name with no alias becomes a plain Node and the engine says "cannot be
// created. A placeholder will be created instead." Facts.compatClass knows which is which.

/** The class the engine creates for an old name: its alias, if that class exists here and can stand in for a node or a resource. */
function aliasOf(facts, name, base) {
  const alias = facts.compatClass(name);
  return alias && facts.hasClass(alias) && (alias === base || facts.isSubclassOf(alias, base)) ? alias : null;
}

defineRule({
  id: 'V008',
  family: 'V',
  title: 'Godot 3 class name in a scene or resource',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  languages: ['scene'],
  summary: 'A node or resource in a .tscn or .tres whose type is a class Godot 4 renamed: KinematicBody2D, Spatial, Sprite, MeshInstance.',
  why: 'Godot 4 has no class with this name. For most of them it keeps an alias and quietly creates the new class, dropping the properties the new class does not have; for the rest the node loads as a plain Node. Either way the scene says something other than what the game gets, and the script on it still extends the old name until V001 is fixed too.',
  checkScene(ctx, rule) {
    const { parsed } = ctx.file;
    if (!parsed.header || ctx.project.target.source === 'godot3') return;
    const { tables } = loadRenames();
    for (const block of parsed.blocks) {
      if (!['node', 'sub_resource', 'gd_resource'].includes(block.tag)) continue;
      const at = block.attrs.get('type');
      const name = at?.value;
      if (typeof name !== 'string' || ctx.facts.hasClass(name)) continue;
      const entry = tables.class.get(name)?.high;
      if (!entry || !replacementExists('class', entry.to, ctx.resolver)) continue;
      const alias = aliasOf(ctx.facts, name, block.tag === 'node' ? 'Node' : 'Resource');
      const named = block.tag === 'node' ? `${backtick(name)} is the Godot 3 name (node ${backtick(block.attrs.get('name')?.value ?? '')}).` : `${backtick(name)} is the Godot 3 name.`;
      const outcome = alias
        ? `Godot 4 still loads it, as a ${backtick(alias)} without the properties that class lacks. ${alias === entry.to ? `Write ${backtick(entry.to)}.` : `The class to write is ${backtick(entry.to)}.`}`
        : `Godot 4 has no alias for it, so ${block.tag === 'node' ? 'the node loads as a plain Node' : 'the resource cannot be created'}. The Godot 4 class is ${backtick(entry.to)}.`;
      ctx.report(rule, {
        s: at.s, e: at.e,
        severity: alias ? 'advisory' : 'error',
        message: `${named} ${outcome}`,
        fix: { tier: 'review', note: `Change the type to ${entry.to}. Properties and scripts that use the old name need the same care: scan again after.`, edits: [{ s: at.s, e: at.e, text: `"${entry.to}"` }] },
        facts: { from: name, to: entry.to, alias },
      });
    }
  },
});

/** Paths of nodes whose name is close to `name`, for "did you mean". */
function similarPaths(root, name) {
  const byName = new Map();
  for (const n of root.descendants()) {
    if (!byName.has(n.name)) byName.set(n.name, []);
    byName.get(n.name).push(n.path);
  }
  return nearest(name, [...byName.keys()]).flatMap((n) => byName.get(n)).slice(0, 3);
}

// ---- F001: the node tree does not hold together ----------------------------------------------

/** A node line that cannot be placed in the tree: see `brokenNodes` in project/scene.mjs. */
function reportUnplaceable(ctx, rule, broken, rootName) {
  const who = broken.name ? backtick(broken.name) : 'a node';
  const say = {
    parent: {
      message: `The \`parent=\` of ${who} is cut off or is not a quoted path, so Godot cannot place the node. The end of the file may have been lost.`,
      note: 'Write the line again as parent="." for a child of the root, or parent="Path/To/Parent", and check that nothing after it was lost.',
    },
    name: {
      message: `The name of a node on this line is not a quoted string, so Godot cannot read the node.`,
      note: 'Write name="Something" with the name in quotes.',
    },
    'second-root': {
      message: `${who} has no \`parent=\`, which makes it a second root: a scene has one${rootName ? `, ${backtick(rootName)}` : ''}. Godot does not load the scene. If this line was cut short, the rest of it was lost.`,
      note: 'Give it parent="." to make it a child of the root, or move it into a scene of its own.',
    },
  }[broken.reason];
  ctx.report(rule, { s: broken.s, e: broken.e, message: say.message, fix: { tier: 'manual', note: say.note } });
}

defineRule({
  id: 'F001',
  family: 'F',
  title: 'Scene structure error',
  severity: 'error',
  confidence: 'high',
  tier: 'manual',
  languages: ['scene'],
  summary: 'A scene with no root node, a node whose parent is not in the scene or is cut off, two siblings with one name, a root that has a parent, a second root, or a signal connection to a node that does not exist.',
  why: 'A scene is a tree written parent first. When a parent path points at nothing, Godot prints "Parent path ... has vanished when instantiating" and hangs the node somewhere else under a changed name (Ghost#Child). With two siblings of one name, Godot 4.2 and 4.4 quietly keep only one of them and 4.6 and later keep both under one name. Either way $Name finds the wrong node, or none.\n\nA node line that is cut off, or a second line with no parent, usually means the file lost its end or was edited by hand: a scene has one root, and Godot cannot place the node, nor can this tool.',
  checkScene(ctx, rule) {
    const file = ctx.file;
    if (!file.isScene) return;
    const { parsed } = file;
    for (const broken of parsed.brokenNodes) reportUnplaceable(ctx, rule, broken, parsed.nodes.find((n) => n.parent === null)?.name);
    if (parsed.nodes.length === 0 && parsed.brokenNodes.length === 0) {
      const head = parsed.blocks[0];
      ctx.report(rule, {
        s: head?.s ?? 0, e: head?.e ?? 0,
        message: 'This scene has no root node: the file holds its header and resources but no [node] line, so Godot cannot load it. The end of the file may have been lost.',
        fix: { tier: 'manual', note: 'Restore the scene from version control, or write its root again: a [node name="..." type="..."] line with no parent, above every other node.' },
      });
      return;
    }
    const first = parsed.nodes[0];
    if (first && first.parent !== null) {
      const at = first.attrs.get('parent');
      ctx.report(rule, {
        s: at.s, e: at.e,
        message: `The first node of the scene, \`${first.name}\`, has a parent (\`${first.parent}\`). The root node of a scene has none.`,
        fix: { tier: 'manual', note: 'Remove parent="..." from the first [node] line, and give the other nodes parents inside the scene.' },
      });
      return;
    }
    const trees = ctx.project.trees;
    const tree = trees.tree(file.res);
    if (!tree.root) return;
    const broken = [];
    for (const p of tree.problems) {
      const { decl } = p;
      const here = nodePathOf(decl);
      if (broken.some((b) => p.parent === b || p.parent.startsWith(`${b}/`))) continue;
      if (p.kind === 'parent-missing') {
        broken.push(here);
        const at = decl.attrs.get('parent');
        const near = similarPaths(tree.root, p.parent.split('/').pop());
        ctx.report(rule, {
          s: at.s, e: at.e,
          message: `\`${decl.name}\` says its parent is \`${p.parent}\`, but the scene has no node at that path.${near.length ? ` Did you mean ${joinList(near.map(backtick), 'or')}?` : ''}`,
          fix: { tier: 'manual', note: `Point parent="..." at a node that is written above this one, or add the missing parent first.` },
        });
      } else if (p.kind === 'duplicate-name') {
        const at = decl.attrs.get('name');
        ctx.report(rule, {
          s: at.s, e: at.e,
          message: `Two children of \`${p.parent === '.' ? tree.root.name : p.parent}\` are both called \`${decl.name}\`. Depending on the version Godot drops one of them or keeps both under one name, and \`$${decl.name}\` cannot tell them apart.`,
          fix: { tier: 'manual', note: 'Give one of them another name, and update the paths that use it.' },
        });
      }
    }
    for (const c of parsed.connections) {
      for (const end of ['from', 'to']) {
        const found = trees.resolve(tree.root, c[end]);
        if (!found.missing) continue;
        const at = c.attrs.get(end);
        ctx.report(rule, {
          s: at.s, e: at.e,
          message: `The connection for signal \`${c.signal}\` ${end === 'from' ? 'starts at' : 'ends at'} \`${c[end]}\`, which is not in this scene.`,
          fix: { tier: 'manual', note: 'Delete the [connection] line, or connect the signal to a node that exists (Node dock > Signals in the editor).' },
        });
      }
    }
  },
});

// ---- F002: references to files and resources that are not there -------------------------------

// Skip comments and complete string literals (including embedded scripts).
// Recognize references inside arrays and dictionaries at their source offsets.
function* resourceReferences(text) {
  const ref = /\b(ExtResource|SubResource)\(\s*(?:"([^"]*)"|(\d+))\s*\)/y;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ';') {
      const end = text.indexOf('\n', i);
      if (end < 0) return;
      i = end;
    } else if (text[i] === '"') {
      while (++i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++;
      }
    } else if (text[i] === 'E' || text[i] === 'S') {
      ref.lastIndex = i;
      const match = ref.exec(text);
      if (match) {
        yield match;
        i = ref.lastIndex - 1;
      }
    }
  }
}

defineRule({
  id: 'F002',
  needsProject: true,
  family: 'F',
  title: 'Scene points at a file or resource that is not there',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  languages: ['scene'],
  summary: 'An ext_resource whose file does not exist, or ExtResource("id") and SubResource("id") with no matching declaration.',
  why: 'Godot loads every ext_resource when it opens the scene. A path with no file behind it prints "Resource file not found" and the scene loads with that property empty; an id nobody declared makes the whole scene fail to load. The game then fails on the first line that uses it.',
  checkScene(ctx, rule) {
    const { project, file } = ctx;
    const { parsed } = file;
    if (!parsed.header) return;
    const assets = project.assets;
    for (const ext of parsed.extResources.values()) {
      const path = ext.path;
      if (!path || !path.startsWith('res://') || /^res:\/\/(\.godot|addons)\//.test(path) || path.includes('::')) continue;
      if (assets.has(path)) continue;
      if (ext.uid && assets.uidTarget(ext.uid)) continue; // Godot finds a moved file by its id
      const at = ext.block.attrs.get('path');
      const swap = assets.otherCase(path);
      const moved = swap ? [] : assets.sameName(path);
      const hint = swap
        ? ` A file named ${backtick(swap)} exists: file names are case sensitive in exported games and on Linux.`
        : moved.length === 1 ? ` ${backtick(moved[0])} exists, so the file was probably moved.` : '';
      const better = swap ?? (moved.length === 1 ? moved[0] : null);
      ctx.report(rule, {
        s: at.s, e: at.e,
        message: `${backtick(path)} does not exist.${hint}`,
        fix: {
          tier: 'review',
          note: better ? `Use ${backtick(better)}.` : 'Point the path at the real file, or remove the resource and the properties that use it.',
          edits: better ? [{ s: at.s, e: at.e, text: `"${better}"` }] : undefined,
        },
        facts: { path },
      });
    }
    for (const m of resourceReferences(file.src)) {
      const id = m[2] ?? m[3];
      const declared = m[1] === 'ExtResource' ? parsed.extResources : parsed.subResources;
      if (declared.has(id)) continue;
      ctx.report(rule, {
        s: m.index, e: m.index + m[0].length,
        message: `${backtick(m[0])} refers to ${m[1] === 'ExtResource' ? 'an [ext_resource]' : 'a [sub_resource]'} with id "${id}", and the file declares none.`,
        fix: { tier: 'manual', note: `Add the ${m[1] === 'ExtResource' ? '[ext_resource ... id="' : '[sub_resource ... id="'}${id}"] block above the nodes, or take the reference out. Let the editor write these blocks when you can.` },
      });
    }
  },
});

// ---- P003: the main scene -------------------------------------------------------------------

defineRule({
  id: 'P003',
  needsProject: true,
  needsConfig: true,
  family: 'P',
  title: 'Main scene is missing',
  severity: 'error',
  confidence: 'high',
  tier: 'manual',
  languages: ['project'],
  summary: 'run/main_scene names a file that does not exist, or is not set although the project has scenes.',
  why: 'Pressing Play opens the main scene. With none set the editor asks which scene to run; with a wrong path the game stops at start with "Cannot open file".',
  checkProject(scan, rule) {
    const project = scan.project;
    const config = project.configFile;
    const ctx = scan.context(config);
    const app = project.config.cfg.sections.get('application');
    const entry = app?.get('run/main_scene');
    const lineRange = (line) => ({ s: config.lineStarts[line - 1], e: config.lineStarts[line] ?? config.src.length });
    if (entry) {
      const target = project.config.mainScene;
      if (!target) return;
      let path = target.startsWith('uid://') ? project.assets.uidTarget(target) : project.assets.localize(target);
      if (!path) return; // an id the project does not carry (the editor's cache may), or not a file of the project
      if (project.assets.hasFile(path)) return;
      const swap = project.assets.otherCase(path);
      const { s, e } = lineRange(entry.line);
      ctx.report(rule, {
        s, e,
        message: `The main scene ${backtick(path)} does not exist.${swap ? ` A file named ${backtick(swap)} does: file names are case sensitive in exported games.` : ''} The game cannot start.`,
        fix: { tier: 'manual', note: 'Project > Project Settings > Application > Run > Main Scene: pick a scene that exists.' },
      });
      return;
    }
    const scenes = project.ownScenes().filter((s) => s.isScene);
    if (!scenes.length) return;
    const header = config.src.search(/^\[application\]/m);
    const line = header === -1 ? 1 : config.position(header).line;
    const { s, e } = lineRange(line);
    ctx.report(rule, {
      s, e,
      severity: 'warning',
      confidence: 'medium',
      message: `The project has ${scenes.length === 1 ? 'a scene' : `${scenes.length} scenes`} but no main scene, so Play has nothing to start.`,
      fix: { tier: 'manual', note: 'Project > Project Settings > Application > Run > Main Scene: pick the scene the game starts in.' },
    });
  },
});

// ---- P005: project.godot is damaged ---------------------------------------------------------

/** What is wrong with a line of project.godot, and what to do about it. */
function describeDamage(problem) {
  const where = `Line ${problem.line} of project.godot`;
  switch (problem.kind) {
    case 'binary':
      return {
        message: `project.godot has a NUL character at line ${problem.line}: it is not a plain text file (a file saved as UTF-16 looks like this).`,
        note: 'Save it again as UTF-8 text, or put back the last good copy (git checkout project.godot).',
      };
    case 'conflict':
      return {
        message: `${where} is a merge-conflict marker (${backtick(problem.text)}) that was committed with the file.`,
        note: 'Keep one side of the conflict: delete the three marker lines (<<<<<<<, =======, >>>>>>>) and the side you do not want.',
      };
    case 'section':
      return {
        message: `${where} (${backtick(problem.text)}) starts a section and never closes it with \`]\`.`,
        note: 'Write it as [section_name] on a line of its own.',
      };
    case 'open':
      return {
        message: `The value of ${backtick(problem.text)} at line ${problem.line} of project.godot never closes its brackets or quotes, so the file ends inside it. It looks cut short.`,
        note: 'Close the value, or put back the last good copy of the file (git checkout project.godot).',
      };
    default:
      return {
        message: `${where} (${backtick(problem.text)}) is neither a [section] nor a key=value line. Godot does not stop on it: it reads the line together with the name of the next setting, so that setting is lost and nothing is said.`,
        note: 'Delete the line, or write it as key=value under the section it belongs to.',
      };
  }
}

defineRule({
  id: 'P005',
  needsProject: true,
  family: 'P',
  title: 'project.godot is damaged',
  severity: 'error',
  confidence: 'high',
  tier: 'manual',
  languages: ['project'],
  summary: 'project.godot has a merge-conflict marker, a section or value that never closes, a line that is neither [section] nor key=value, or a NUL character.',
  why: 'Godot reads project.godot whole when it opens a project. A merge-conflict marker, a bracket or quote that never closes, or a NUL character makes it refuse: the project does not open, and the exit code can still be 0. A stray line is read as part of the name of the next setting, so that setting is lost without a word.\n\nThe usual causes are a merge conflict that was committed with its markers, a file cut short by a crashed save or by an assistant that rewrote it, a hand edit that dropped a bracket, and a file saved as UTF-16. This tool cannot read the Godot version from a file Godot refuses.',
  checkProject(scan, rule) {
    const project = scan.project;
    const [problem] = project.config.problems;
    if (!problem) return;
    const config = project.configFile;
    const ctx = scan.context(config);
    const s = config.lineStarts[problem.line - 1];
    const e = config.lineStarts[problem.line] ?? config.src.length;
    const { message, note } = describeDamage(problem);
    // Only a file Godot refuses leaves the scan without the settings: a stray line costs the next setting, which is read the same way here.
    const refused = project.config.refusal ? ' Godot cannot open the project. This scan cannot tell which Godot version it is for, and what depends on the settings (input actions, autoloads, the main scene) may be wrong until the file is fixed.' : '';
    ctx.report(rule, {
      s, e,
      ...(problem.kind === 'binary' ? { evidence: '' } : {}),
      message: `${message}${refused}`,
      fix: { tier: 'manual', note },
    });
  },
});

// ---- R005: an editor connection to a function that is not there -------------------------------

defineRule({
  id: 'R005',
  family: 'R',
  title: 'Editor signal connection points at a missing function',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  languages: ['scene'],
  summary: 'A [connection] in a scene whose method the target node\'s script (or class) does not have.',
  why: 'The scene file connects a signal to a function by name. Godot 4 does not check that the function exists, neither when the scene loads nor when the signal fires, so the signal does nothing and prints nothing. The editor of Godot 3 named these functions _on_Button_pressed; Godot 4 names them _on_button_pressed.',
  checkScene(ctx, rule) {
    const { project, file } = ctx;
    if (!file.isScene) return;
    const trees = project.trees;
    const tree = trees.tree(file.res);
    if (!tree.root) return;
    for (const c of file.parsed.connections) {
      if (!c.method) continue;
      if (trees.resolve(tree.root, c.from).missing) continue; // F001 says the signal's node is not there
      const found = trees.resolve(tree.root, c.to);
      const target = found.node;
      if (!target || target.unknown || target.scriptEmbedded) continue;
      const at = c.attrs.get('method');
      if (target.scriptRes) {
        const script = project.scripts.get(target.scriptRes);
        if (!script) continue; // the script file is missing: F002 says so
        const model = script.model;
        const { models, complete } = ctx.resolver.chain(model);
        if (!complete || ctx.resolver.hasDynamicMembers(model)) continue;
        const hit = ctx.resolver.lookupMember(model, c.method);
        if (hit.kind) continue; // a function, an engine method or anything else with that name: not missing
        const own = [...new Set(models.flatMap((m) => [...m.funcs.keys()]))];
        // The function the script has in place of the one the scene names. A patch only for a name that is certainly the same handler:
        // the same name in another case, or the same handler with a word more or less (`_on_start_pressed` for `_on_start_button_pressed`).
        // A name a few letters away may be another handler (`_on_start_button_pressed`, `_on_quit_button_pressed`): that is a hint, not a patch.
        const sure = strongMatch(c.method, own) ?? handlerFor(c.method, c.signal, own);
        const named = sure ? [sure] : nearest(c.method, own, { limit: 2, edits: 2 });
        // That function may already be connected to this signal by another line: pointing this one at it would connect it twice.
        const twice = sure && file.parsed.connections.some((o) => o !== c && o.from === c.from && o.to === c.to && o.signal === c.signal && o.method === sure);
        const add = `add \`func ${c.method}()\` to ${script.rel}`;
        const note = twice
          ? `Remove this connection (Node dock > Signals): ${backtick(sure)} is already connected to \`${c.signal}\` of \`${c.from}\`.`
          : sure
            ? `Point the connection at ${backtick(sure)}, which ${script.rel} already has: change the method in the [connection] line. Or rename that function to ${backtick(c.method)}.`
            : named.length
              ? `If ${joinList(named.map(backtick), 'or')} is the handler you meant, change the method in the [connection] line to it. If not, ${add}.`
              : `${add[0].toUpperCase()}${add.slice(1)}, or remove the connection (Node dock > Signals).`;
        ctx.report(rule, {
          s: at.s, e: at.e,
          message: `The scene connects \`${c.signal}\` of \`${c.from}\` to \`${c.method}\`, but \`${script.rel}\` has no function with that name.${named.length ? ` It has ${joinList(named.map(backtick))}${twice ? `, which this scene already connects to \`${c.signal}\`` : ''}.` : ''}`,
          fix: {
            tier: 'review',
            note,
            edits: sure && !twice ? [{ s: at.s, e: at.e, text: `"${sure}"` }] : undefined,
          },
          facts: { signal: c.signal, method: c.method, script: script.rel },
        });
      } else if (target.type && ctx.facts.hasClass(target.type) && !target.instanceOf) {
        if (ctx.facts.resolve(target.type, c.method)) continue;
        ctx.report(rule, {
          s: at.s, e: at.e,
          message: `The scene connects \`${c.signal}\` of \`${c.from}\` to \`${c.method}\` on \`${c.to === '.' ? target.name : c.to}\`, which is a ${backtick(target.type)} with no script, so nothing defines \`${c.method}\`.`,
          fix: { tier: 'manual', note: 'Attach the script that has the function to that node, or connect the signal to a node that has it.' },
          facts: { signal: c.signal, method: c.method },
        });
      }
    }
  },
});
