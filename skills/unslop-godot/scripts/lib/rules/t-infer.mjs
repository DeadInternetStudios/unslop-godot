// T001: `:=` on a value that has no type.

import { defineRule } from './registry.mjs';
import { docsUrl } from './util.mjs';
import { untypedInitializer } from '../analysis/variant.mjs';

const tick = (s) => `\`${s}\``;

function shown(ctx, node) {
  const text = ctx.text(node).replace(/\s+/g, ' ').trim();
  return text.length > 52 ? `${text.slice(0, 49)}...` : text;
}

defineRule({
  id: 'T001',
  family: 'T',
  title: '`:=` on a value that has no type',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  cascades: true,
  summary: '`var hp := d["hp"]`, `var t := $Label.text`, `var x := clamp(a, 0, 1)`, `var n := some_untyped_var`: `:=` copies the type of the right-hand side, and that side is a Variant.',
  why: '`:=` gives the variable the type of what is on the right. Godot stops when there is none: "Cannot infer the type of "x" variable because the value doesn\'t have a set type" (or, for an engine call that returns Variant, "The variable type is being inferred from a Variant value", an error by default).\n\nA Variant is what you get from an untyped variable or parameter, a value of an untyped Array or Dictionary, `JSON.parse_string`, `get()`, `get_meta()`, `pop_back()`, `clamp()`, `max()`, `lerp()`, `abs()`, a function declared without `->`, `await` on a signal, and any property or method that the object\'s class does not have (`$Label.text`: `$Label` is a Node). Writing `=` makes the variable a Variant. When a class was behind the value (an untyped variable that holds a node, a function without `->` that returns one), Godot had typed the variable with that class despite the error, so a `:=` further down that reads it can stop working too; `fix` repeats until none is left.',
  check(ctx, rule) {
    for (const decl of ctx.nodes('VarDecl')) {
      if (!decl.inferred || decl.isConst || !decl.init || !decl.inferAt) continue;
      const reason = untypedInitializer(ctx, decl.init);
      if (!reason) continue;
      const rhs = shown(ctx, decl.init);
      const culprit = shown(ctx, reason.node);
      const message = culprit === rhs
        ? `\`:=\` needs a value with a known type, but ${tick(culprit)} ${reason.because}.`
        : `\`:=\` needs a value with a known type, but ${tick(rhs)} has none: ${tick(culprit)} ${reason.because}.`;
      ctx.report(rule, {
        s: decl.inferAt.s,
        e: decl.inferAt.e,
        confidence: reason.confidence,
        message,
        fix: {
          tier: 'auto',
          note: `Write \`=\` instead of \`:=\`. To keep a type, write it out (put the real class in place of \`Type\`): \`var ${decl.name}: Type = ${rhs}\`.`,
          edits: [{ s: decl.inferAt.s, e: decl.inferAt.e, text: '=' }],
        },
        facts: { variable: decl.name, value: rhs, variantBecause: `${culprit} ${reason.because}` },
        docs: [docsUrl(ctx.target.label, 'tutorials/scripting/gdscript/static_typing.html')],
      });
    }
  },
});
