// T027: a class name that Godot already uses.
//
// `class_name` (and an inner `class`) registers a name for the whole project. Godot refuses a name
// that a native class, a built-in type, an autoload or another script's class_name has. All four
// were measured on 4.2.2 and 4.7.2: the script that declares the name does not load
// ("Class "X" hides a native class." / "... a built-in type." / "... an autoload singleton." /
// "... a global script class.").

import { defineRule } from './registry.mjs';
import { backtick, classDocsUrl, docsUrl } from './util.mjs';
import { VALUE_TYPES } from '../analysis/builtins.mjs';

const GLOBAL_CLASS_DOCS = 'tutorials/scripting/gdscript/gdscript_basics.html#registering-named-classes';

function* innerClasses(model) {
  for (const inner of model.inner.values()) {
    yield inner;
    yield* innerClasses(inner);
  }
}

/** The range of whole lines `[s, e)` covers, when nothing but blanks and a comment shares them. */
function ownLines(ctx, s, e) {
  const { file, ast } = ctx;
  const first = file.position(s).line;
  if (file.position(Math.max(s, e - 1)).line !== first) return null;
  const lineStart = ast.lineStarts[first - 1];
  const lineEnd = ast.lineStarts[first] ?? file.src.length;
  if (!/^[ \t]*$/.test(file.src.slice(lineStart, s))) return null;
  if (!/^[ \t]*(#.*)?\r?\n?$/.test(file.src.slice(e, lineEnd))) return null;
  return { s: lineStart, e: lineEnd };
}

/** Why Godot refuses `name` as the name of a class declared in `file`, or null. */
function clash(ctx, name, file) {
  const { facts, project } = ctx;
  if (VALUE_TYPES.has(name) || name === 'Variant') return { kind: 'builtin', what: 'a built-in type', engine: 'hides a built-in type' };
  if (facts.hasClass(name)) return { kind: 'native', what: 'a class of the engine', engine: 'hides a native class' };
  return null;
}

defineRule({
  id: 'T027',
  family: 'T',
  title: 'Class name that Godot already uses',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`class_name Timer`, `class_name Player` in two scripts, or `class_name GameManager` in the script that is the autoload `GameManager`: Godot refuses the name and the script does not load.',
  why: 'A class_name is a name for the whole project, so it must be new. Godot stops loading the script that reuses a name of an engine class ("Class \'Timer\' hides a native class."), of a built-in type, of an autoload ("Class \'GameManager\' hides an autoload singleton."; the autoload name already is the global name of its script, so the class_name adds nothing) or of another script ("Class \'Player\' hides a global script class."; a copied script that kept its class_name does this). The same errors come from an inner `class` with such a name. Rename one of them, and delete the class_name in an autoload.',
  check(ctx, rule) {
    const { project, model, file } = ctx;
    if (!model) return;

    const own = model.classNameNode;
    if (own?.nameTok && model.className) {
      const name = model.className;
      const hit = clash(ctx, name, file);
      const autoload = project.autoloads.get(name);
      const claimants = project.duplicateClassNames.get(name)?.filter((f) => f !== file) ?? [];
      const here = backtick(name);
      if (hit) {
        ctx.report(rule, {
          s: own.nameTok.s, e: own.nameTok.e,
          message: `${here} is the name of ${hit.what}, so Godot refuses it for a class: "Class "${name}" ${hit.engine}." and the script does not load.`,
          fix: { tier: 'manual', note: `Give the class a name of its own (for example ${backtick(`Game${name}`)}) and change it where other scripts use it.` },
          facts: { name, clash: hit.kind },
          docs: hit.kind === 'native' ? [classDocsUrl(ctx.target, name, `class-${name.toLowerCase()}`), docsUrl(ctx.target, GLOBAL_CLASS_DOCS)] : [docsUrl(ctx.target, GLOBAL_CLASS_DOCS)],
        });
      } else if (autoload) {
        const sameScript = autoload.script === file;
        const kw = own.extends?.tok ? /\bextends\b/.exec(ctx.text({ s: own.nameTok.e, e: own.extends.tok.s })) : null;
        let edit = null;
        if (sameScript) {
          if (!own.extends) {
            const lines = ownLines(ctx, own.s, own.e);
            if (lines) edit = { s: lines.s, e: lines.e, text: '' };
          } else if (kw) {
            edit = { s: own.s, e: own.nameTok.e + kw.index, text: '' };
          }
        }
        ctx.report(rule, {
          s: own.nameTok.s, e: own.nameTok.e,
          message: sameScript
            ? `This script is the autoload ${here}, and the autoload name already is a global name for it. Declaring \`class_name ${name}\` as well is an error: "Class "${name}" hides an autoload singleton." The script does not load.`
            : `${here} is also the name of an autoload (${backtick(autoload.path)}), so Godot refuses this class_name: "Class "${name}" hides an autoload singleton." The script does not load.`,
          fix: edit
            ? { tier: 'review', note: `Delete the class_name line. Other scripts keep using ${here}: the autoload name is the global name (as a type hint, or to read its variables and call its functions).`, edits: [edit] }
            : { tier: 'manual', note: sameScript ? `Delete the class_name: the autoload name ${here} is already global.` : `Rename the class, or rename the autoload in Project Settings > Globals.` },
          facts: { name, clash: 'autoload', autoload: autoload.path },
          docs: [docsUrl(ctx.target, 'tutorials/scripting/singletons_autoload.html')],
        });
      } else if (claimants.length) {
        const where = claimants.map((f) => backtick(f.rel)).join(', ');
        ctx.report(rule, {
          s: own.nameTok.s, e: own.nameTok.e,
          message: `${here} is also declared in ${where}. Two scripts cannot share a class_name: Godot says "Class "${name}" hides a global script class." about one of them (which one depends on the order it loads them) and that script does not load.`,
          fix: { tier: 'manual', note: `Keep ${here} in one script. Rename it in the other (and where it is used), or delete the script that is a leftover copy.` },
          facts: { name, clash: 'script', others: claimants.map((f) => f.rel) },
          docs: [docsUrl(ctx.target, GLOBAL_CLASS_DOCS)],
        });
      }
    }

    // An inner class that takes the name of a global class, a native class or a built-in type.
    const allInner = [...innerClasses(model)];
    for (const inner of allInner) {
      const nameTok = inner.node?.nameTok;
      if (!nameTok) continue;
      const name = inner.name;
      const hit = clash(ctx, name, file);
      const globalScript = project.classNames.has(name) && !project.autoloads.has(name) ? project.classNames.get(name) : null;
      const here = backtick(name);
      if (hit) {
        ctx.report(rule, {
          s: nameTok.s, e: nameTok.e,
          message: `The inner class ${here} has the name of ${hit.what}: Godot says "Class "${name}" ${hit.engine}." and the script does not load.`,
          fix: { tier: 'manual', note: `Rename the inner class (for example ${backtick(`My${name}`)}) and the places that use it in this script.` },
          facts: { name, clash: hit.kind, inner: true },
          docs: [docsUrl(ctx.target, GLOBAL_CLASS_DOCS)],
        });
      } else if (globalScript) {
        ctx.report(rule, {
          s: nameTok.s, e: nameTok.e,
          message: `The inner class ${here} has the name of the global class ${here} (${backtick(globalScript.rel)}). Godot says "Class "${name}" hides a global script class." and this script does not load.`,
          fix: { tier: 'manual', note: `Rename the inner class, or use the global class and delete the inner one.` },
          facts: { name, clash: 'script', inner: true, other: globalScript.rel },
          docs: [docsUrl(ctx.target, GLOBAL_CLASS_DOCS)],
        });
      }
    }
  },
});
