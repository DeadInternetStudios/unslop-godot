// K009: vectors and colors written with JSON.stringify.
//
// JSON has numbers, strings, arrays and dictionaries, and nothing else. `JSON.stringify` writes any
// other Godot value as the text `str()` makes of it: a Vector2 becomes the string "(1.0, 2.0)".
// `JSON.parse_string` gives that string back, and a String cannot be assigned to a Vector2 or to
// `position`. Measured on 4.2.2 and 4.7.2 (tools/probes/json-roundtrip.gd): Vector2, Vector3 and
// Color, and also Vector2i/3i/4/4i, Rect2/2i, Transform2D/3D, Basis, Quaternion, Plane, AABB,
// Projection and PackedVector2Array all come out as one quoted string; reading it back and assigning
// it fails with "Trying to assign value of type 'String' to a variable of type 'Vector2'".

import { defineRule } from './registry.mjs';
import { backtick, classDocsUrl, declarationFor, docsUrl, joinList } from './util.mjs';

const TEXT_TYPES = new Set([
  'Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i', 'Color', 'Rect2', 'Rect2i',
  'Transform2D', 'Transform3D', 'Basis', 'Quaternion', 'Plane', 'AABB', 'Projection', 'PackedVector2Array',
]);

const MAX_NAMES = 3;

/** True when the value is of a type JSON writes as text: `{ type }` or null. */
function textType(e) {
  const t = e?._t;
  return t?.k === 'inst' && !t.weak && TEXT_TYPES.has(t.name) ? t.name : null;
}

/**
 * What goes into the value `e` of a `JSON.stringify` call: `{ label, node }` for each leaf, reading
 * dictionary and array literals, and a variable that was set to one (with the entries put in later).
 */
function leaves(ctx, e, label, fn, depth = 0) {
  if (!e || depth > 4) return [];
  if (e.type === 'DictLit') {
    return e.pairs.flatMap((pair) => leaves(ctx, pair.value, pair.key.type === 'Literal' && pair.key.kind !== 'int' ? String(pair.key.value ?? pair.key.raw) : ctx.text(pair.key), fn, depth + 1));
  }
  if (e.type === 'ArrayLit') return e.items.flatMap((el, i) => leaves(ctx, el, `${label}[${i}]`, fn, depth + 1));
  if (e.type === 'Name' && depth === 0) {
    const local = declarationFor(e, e.name);
    const decl = local ? (local.decl.type === 'VarDecl' ? local.decl : null) : ctx.model.vars.get(e.name);
    if (!decl) return [{ label, node: e }]; // a parameter, a loop variable or something the engine provides: the value itself
    const inScope = (n) => (local ? n._fn === fn : true);
    const out = decl.init ? leaves(ctx, decl.init, e.name, fn, depth + 1) : [];
    for (const assign of ctx.nodes('Assign')) {
      const t = assign.target;
      if (assign.op !== '=' || t.type !== 'Index' || t.obj.type !== 'Name' || t.obj.name !== e.name || !inScope(assign)) continue;
      out.push(...leaves(ctx, assign.value, t.index.type === 'Literal' && t.index.kind !== 'int' ? String(t.index.value ?? t.index.raw) : ctx.text(t.index), fn, depth + 1));
    }
    return out;
  }
  return [{ label, node: e }];
}

defineRule({
  id: 'K009',
  family: 'K',
  title: 'A vector or color is written with JSON.stringify and comes back as text',
  severity: 'warning',
  confidence: 'high',
  tier: 'manual',
  languages: ['gdscript'],
  summary: '`JSON.stringify` writes a Vector2, Vector3, Color, Rect2 or Transform as a string such as "(1.0, 2.0)", and `JSON.parse_string` reads that string back: assigning it to a Vector2 or to `position` fails.',
  why: 'JSON only has numbers, strings, booleans, arrays and dictionaries. Any other Godot value is written as the text `str()` makes of it, so a save file holds "(1.0, 2.0)" where the code had a Vector2, and loading it gives a String that cannot be used as a position.\n\nMeasured on 4.2 and 4.7: Vector2, Vector3, Color, the integer and 4D vectors, Rect2, Transform2D and 3D, Basis, Quaternion, Plane, AABB, Projection and PackedVector2Array all come out as one quoted string, and assigning the parsed value fails with "Trying to assign value of type \'String\' to a variable of type \'Vector2\'". Numbers are not safe either: every number comes back as a float, so an int compared in a `match` or used as a dictionary key no longer matches. Godot 4.4 added `JSON.from_native` and `JSON.to_native`, which keep these types; before that, write the numbers (`[v.x, v.y]`) and rebuild the vector, or save with `var_to_str`, `FileAccess.store_var` or `ConfigFile`, which keep them.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3 || !ctx.facts.hasClass('JSON')) return;
    if (ctx.file.src.includes('to_native') || ctx.file.src.includes('str_to_var')) return; // the script already converts them back
    for (const call of ctx.nodes('Call')) {
      const c = call.callee;
      if (c.type !== 'Attr' || c.name !== 'stringify' || c.obj.type !== 'Name' || c.obj.name !== 'JSON' || !call.args.length) continue;
      if (ctx.project.globalClass('JSON') || ctx.model.own('JSON')) continue;
      const found = leaves(ctx, call.args[0], ctx.text(call.args[0]), call._fn).map((l) => ({ ...l, type: textType(l.node) })).filter((l) => l.type);
      if (!found.length) continue;
      const names = found.slice(0, MAX_NAMES).map((l) => `${backtick(l.label)} (${l.type})`);
      const list = found.length > MAX_NAMES ? `${names.join(', ')} and ${found.length - MAX_NAMES} more` : joinList(names);
      const modern = ctx.facts.resolve('JSON', 'from_native');
      const fix = modern
        ? `Write ${backtick('JSON.stringify(JSON.from_native(data))')} and read with ${backtick('JSON.to_native(JSON.parse_string(text))')}: both keep vectors, colors and integers. Or write the numbers (${backtick('[v.x, v.y]')}) and rebuild the vector when loading.`
        : `Write the numbers and rebuild the value when loading (${backtick('"pos": [v.x, v.y]')} and ${backtick('Vector2(a[0], a[1])')}), or save with ${backtick('var_to_str')} / ${backtick('FileAccess.store_var')} / ${backtick('ConfigFile')}, which keep vectors and colors. ${backtick('JSON.from_native')} needs Godot 4.4.`;
      ctx.report(rule, {
        s: call.s, e: call.e,
        message: `${list} ${found.length === 1 ? 'is' : 'are'} written by ${backtick('JSON.stringify')} as text, not as ${found.length === 1 ? 'a vector' : 'vectors'}: the file holds a string like "(1.0, 2.0)", and reading it back gives a String that cannot be assigned to a Vector2, a Color or ${backtick('position')}.`,
        fix: { tier: 'manual', note: fix },
        facts: { values: found.map((l) => ({ name: l.label, type: l.type })) },
        docs: [classDocsUrl(ctx.target, 'JSON', 'class-json-method-stringify'), docsUrl(ctx.target, 'tutorials/io/saving_games.html')],
      });
    }
  },
});
