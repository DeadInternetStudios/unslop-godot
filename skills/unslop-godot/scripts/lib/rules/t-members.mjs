// T009: a variable, constant or signal that has the name of something the script inherits.
// T019: a function that has the name of a method the engine class already has.
//
// Both are errors Godot reports while it loads the script, so the script does not load and the
// node runs without any of its code. What counts as a clash was measured on 4.2.2 and 4.7.2 (see
// docs/phase0.md): a property, signal or constant of the engine class, or any member of a parent
// script, clashes with a new `var`, `const` or `signal`; a method of the engine class does not
// (`var hide = false` loads), and a function named like an engine property loads too.

import { defineRule } from './registry.mjs';
import { backtick, classDocsUrl } from './util.mjs';
import { warningLevel } from '../warnings.mjs';

const NATIVE_KINDS = new Set(['property', 'signal', 'constant']);

function* modelsOf(model) {
  yield model;
  for (const inner of model.inner.values()) yield* modelsOf(inner);
}

/** How many members a class declares: an inner class with one member would be left without a body by deleting it. */
const memberCount = (m) => m.vars.size + m.consts.size + m.funcs.size + m.signals.size + m.enums.size + m.inner.size + m.salvaged.size;

const anchor = (cls, kind, name) => `class-${cls.toLowerCase()}-${kind}-${name.replace(/_/g, '-')}`;

/** "enemy" for res://scripts/enemy.gd, or the class_name when there is one: what to call a renamed member after. */
function ownerWord(ctx, model) {
  const raw = model.className ?? model.name ?? ctx.file.rel.replace(/^.*\//, '').replace(/\.\w+$/, '');
  return raw.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/** What a script parent calls itself: its class_name, the inner class name, or its file. */
function scriptName(model) {
  return model.className ?? model.name ?? (model.path ? model.path.replace(/^res:\/\//, '') : 'a parent script');
}

// ---------------------------------------------------------------------------
// T009

/** What the engine class's own property starts as, for the properties a script re-declares by habit. */
const STARTS_AS = {
  velocity: 'zero', linear_velocity: 'zero', angular_velocity: 'zero', position: 'zero', global_position: 'zero',
  rotation: 'zero', rotation_degrees: 'zero', z_index: 'zero', skew: 'zero', frame: 'zero',
  scale: 'one', visible: 'true', flip_h: 'false', flip_v: 'false', disabled: 'false',
  modulate: 'white', self_modulate: 'white', text: 'empty',
};

const SPELLINGS = {
  zero: ['0', '0.0', 'Vector2.ZERO', 'Vector2(0,0)', 'Vector2(0.0,0.0)', 'Vector2()', 'Vector3.ZERO', 'Vector3(0,0,0)', 'Vector3(0.0,0.0,0.0)', 'Vector3()'],
  one: ['Vector2.ONE', 'Vector2(1,1)', 'Vector2(1.0,1.0)', 'Vector3.ONE', 'Vector3(1,1,1)', 'Vector3(1.0,1.0,1.0)'],
  true: ['true'],
  false: ['false'],
  white: ['Color.WHITE', 'Color(1,1,1)', 'Color(1,1,1,1)', 'Color(1.0,1.0,1.0)', 'Color(1.0,1.0,1.0,1.0)'],
  empty: ['""', "''"],
};

/** The range to delete so that a declaration on lines of its own is gone, or null when it shares its lines. */
function declarationLines(ctx, v) {
  const { file, ast } = ctx;
  const first = file.position(v.s).line;
  const last = file.position(Math.max(v.s, v.e - 1)).line;
  if (first !== last || v.annotations.length || v.accessors) return null;
  const lineStart = ast.lineStarts[first - 1];
  const lineEnd = ast.lineStarts[first] ?? file.src.length;
  if (!/^[ \t]*$/.test(file.src.slice(lineStart, v.s))) return null;
  if (!/^[ \t]*(#.*)?\r?\n?$/.test(file.src.slice(v.e, lineEnd))) return null;
  return { s: lineStart, e: lineEnd };
}

/** True when `var name = <init>` only says what the engine's property already is, so deleting it changes nothing. */
function redundantDeclaration(ctx, v, hit) {
  const starts = STARTS_AS[v.name];
  if (!starts || v.isConst) return false;
  if (v.typeRef) {
    const type = ctx.text(v.typeRef).replace(/\s+/g, '');
    const want = hit.type;
    const same = type === want || (want === 'StringName' && type === 'String') || (want === 'float' && type === 'int');
    if (!same) return false;
  }
  if (!v.init) return true;
  const text = ctx.text(v.init).replace(/\s+/g, '');
  return SPELLINGS[starts].includes(text);
}

defineRule({
  id: 'T009',
  family: 'T',
  title: 'Member with the name of one the script already inherits',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`var velocity = Vector2.ZERO` in a `CharacterBody2D` script, `var name` in a `Node` script, `signal ready`, or a variable that a parent script already declares: Godot refuses to load the script.',
  why: 'A script extends an engine class, so everything that class has (its properties, signals and constants) is already a member of the script. Declaring `var position`, `var name` or `var velocity` again is a second declaration of the same member, and Godot stops loading the script with "Member \'velocity\' redefined (original in native class \'CharacterBody2D\')".\n\nA script that extends another script gets the same error for any name its parent declares. The node then runs without the script. Godot 3 scripts declared their own `velocity`; in Godot 4 `CharacterBody2D` and `CharacterBody3D` have it built in. Deleting the declaration is right when the node\'s own property is what the code meant; otherwise give the variable another name.',
  check(ctx, rule) {
    const { resolver, facts } = ctx;
    for (const model of modelsOf(ctx.model)) {
      const chain = resolver.chain(model);
      const parents = chain.models.slice(1);
      const decls = [
        ...[...model.vars.values()].map((node) => ({ node, what: 'variable' })),
        ...[...model.consts.values()].map((node) => ({ node, what: 'constant' })),
        ...[...model.signals.values()].map((node) => ({ node, what: 'signal' })),
        ...[...model.enums.values()].map((node) => ({ node, what: 'enum' })),
      ];
      for (const { node, what } of decls) {
        const name = node.name;
        const nameTok = node.nameTok;
        if (!name || !nameTok) continue;

        const parent = parents.find((p) => p.own(name));
        if (parent) {
          const base = scriptName(parent);
          ctx.report(rule, {
            s: nameTok.s, e: nameTok.e,
            message: `${backtick(name)} is already declared in ${backtick(base)}, which this script extends. Godot refuses a second ${what} with that name ("The member "${name}" already exists in parent class ${base}.") and the script does not load.`,
            fix: { tier: 'review', note: `Delete this declaration to use the parent's ${backtick(name)}, or give this one another name (for example ${backtick(`${ownerWord(ctx, model)}_${name}`)}) and use that name in this script.` },
            facts: { member: name, kind: what, parent: base },
          });
          continue;
        }

        if (!chain.native || what === 'enum') continue;
        const hit = facts.resolve(chain.native, name);
        if (!hit || !NATIVE_KINDS.has(hit.kind)) continue;
        // The facts guess a property from a getter and setter pair, or keep a name for old projects. The engine only
        // refuses what its class database registers (measured: 97 of 126 guessed properties were not registered).
        if (hit.implicit || hit.compat) continue;
        const article = hit.kind === 'property' ? 'a property' : hit.kind === 'signal' ? 'a signal' : 'a constant';
        const redundant = hit.kind === 'property' && what === 'variable' && redundantDeclaration(ctx, node, hit);
        const lines = redundant && (model === ctx.model || memberCount(model) > 1) ? declarationLines(ctx, node) : null;
        const builtIn = name === 'velocity' && /^CharacterBody[23]D$/.test(hit.owner) ? ` In Godot 4 ${backtick(hit.owner)} has a built-in ${backtick('velocity')} that ${backtick('move_and_slide()')} reads and writes.` : '';
        const rename = backtick(`${ownerWord(ctx, model)}_${name}`);
        let note;
        if (lines) note = `The node already has ${backtick(name)} and your line only repeats its starting value: delete the line, and the code that uses ${backtick(name)} keeps working.`;
        else if (what === 'variable' && hit.kind === 'property') note = `If the code means the node's own ${backtick(name)}, delete this declaration and set the starting value in ${backtick('_ready()')}. If it is something else, rename it (for example ${rename}) everywhere in this script and in the scripts that read it.`;
        else note = `Rename it (for example ${rename}) everywhere in this script and in the scripts that read it.`;
        ctx.report(rule, {
          s: nameTok.s, e: nameTok.e,
          message: `${backtick(name)} is already ${article} of ${backtick(hit.owner)}, so this script cannot declare it again. Godot says "Member "${name}" redefined (original in native class '${hit.owner}')" and the script does not load.${builtIn}`,
          fix: lines
            ? { tier: 'review', note, edits: [{ s: lines.s, e: lines.e, text: '' }] }
            : { tier: 'review', note },
          facts: { member: name, kind: what, owner: hit.owner, nativeKind: hit.kind },
          docs: [classDocsUrl(ctx.target, hit.owner, anchor(hit.owner, hit.kind, name))],
        });
      }
    }
  },
});

// ---------------------------------------------------------------------------
// T019

defineRule({
  id: 'T019',
  family: 'T',
  title: 'Function with the name of an engine method',
  severity: 'error',
  confidence: 'high',
  tier: 'review',
  summary: '`func get_name()`, `func queue_free()`, `func set_position(x, y)` or `func add_child(n)` in a `Node` script: the engine class already has that method, and Godot refuses to load the script.',
  why: 'Only the callbacks the engine documents as virtual (`_ready`, `_process`, `_draw` ...) can be overridden. A function that has the name of any other method of the engine class does not override it: Godot says "The method \'get_name()\' overrides a method from native class \'Node\'. This won\'t be called by the engine and may not work as expected." That warning is an error unless the project turns it down, so by default the script does not load.\n\nA script that calls the engine method from inside (`queue_free()` in your own `queue_free()`) would also loop. Give the function a name of its own (`get_display_name`, `die`, `place_at`).',
  check(ctx, rule) {
    const { resolver, facts } = ctx;
    const level = warningLevel(ctx.project, 'NATIVE_METHOD_OVERRIDE');
    for (const model of modelsOf(ctx.model)) {
      const chain = resolver.chain(model);
      if (!chain.native) continue;
      for (const fn of model.funcs.values()) {
        const name = fn.name;
        if (!name || name.startsWith('_') || fn.isStatic || !fn.nameTok) continue;
        if (chain.models.slice(1).some((p) => p.funcs.has(name))) continue; // overriding a parent script's function is how scripts extend each other
        const hit = facts.resolve(chain.native, name);
        if (!hit || hit.kind !== 'method') continue;
        const flags = String(hit.flags ?? '');
        if (/\b(virtual|static)\b/.test(flags)) continue;
        const loads = level === 'error';
        ctx.report(rule, {
          s: fn.nameTok.s, e: fn.nameTok.e,
          severity: loads ? 'error' : 'warning',
          message: loads
            ? `${backtick(`${name}()`)} is already a method of ${backtick(hit.owner)}. A script cannot replace it: Godot says "This won't be called by the engine and may not work as expected", and by default that stops the script from loading.`
            : `${backtick(`${name}()`)} is already a method of ${backtick(hit.owner)}. The project turned the warning down, so the script loads, but Godot says this function "won't be called by the engine and may not work as expected".`,
          fix: { tier: 'review', note: `Rename it (and the calls to it) to a name of your own, for example ${backtick(`${ownerWord(ctx, model)}_${name.replace(/^(get|set|is)_/, '')}`)}. Keep the engine's ${backtick(`${name}()`)} for the engine.` },
          facts: { method: name, owner: hit.owner, level },
          docs: [classDocsUrl(ctx.target, hit.owner, anchor(hit.owner, 'method', name))],
        });
      }
    }
  },
});
