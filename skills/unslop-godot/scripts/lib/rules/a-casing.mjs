// A005: C# casing in GDScript. `GetNode`, `QueueFree`, `Position`, `Vector2.Zero`.
//
// Reported only when the snake_case (or UPPER_CASE) spelling exists on the same
// receiver at the project's Godot version, so the fix is known to be real.

import { defineRule } from './registry.mjs';

const tick = (s) => `\`${s}\``;

const PASCAL = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;

export function toSnake(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

function toConstant(name) {
  return toSnake(name).toUpperCase();
}

/** The GDScript spelling of a C# member name on `cls`, or null. */
function gdscriptSpelling(facts, cls, name) {
  const snake = toSnake(name);
  if (snake !== name && facts.resolve(cls, snake, { kinds: ['method', 'property', 'signal'] })) return snake;
  const constant = toConstant(name);
  if (facts.resolve(cls, constant, { kinds: ['constant'] })) return constant;
  return null;
}

defineRule({
  id: 'A005',
  family: 'A',
  title: 'C# casing in GDScript',
  severity: 'error',
  confidence: 'high',
  tier: 'auto',
  summary: '`GetNode`, `QueueFree`, `EmitSignal`, `Position`, `Vector2.Zero`: the C# spelling of an API that GDScript names in snake_case or UPPER_CASE.',
  why: 'GDScript uses snake_case for methods and properties and UPPER_CASE for constants. The C# names do not exist there; the line fails when it runs.',
  check(ctx, rule) {
    const { facts } = ctx;
    const foreign = ctx.project.allFiles.some((f) => f.endsWith('.cs') || f.endsWith('.gdextension'));
    for (const n of ctx.nodes('Attr')) {
      if (!PASCAL.test(n.name) || n._hit?.kind) continue;
      if (!n._recv) {
        // Receiver unknown (a Variant): flag only when nothing in the project could define the name.
        if (foreign || ctx.project.declared.has(n.name) || ctx.literals.has(n.name)) continue;
        const to = toSnake(n.name);
        if (to === n.name || !facts.memberExists(to)) continue;
        ctx.report(rule, {
          s: n.nameTok.s, e: n.nameTok.e,
          confidence: 'medium',
          message: `${tick(n.name)} is the C# spelling; GDScript calls it ${tick(to)}.`,
          fix: { tier: 'review', note: `Rename to ${to}.`, edits: [{ s: n.nameTok.s, e: n.nameTok.e, text: to }] },
          facts: { from: n.name, to, class: null },
        });
        continue;
      }
      const recv = n._recv;
      let cls = null;
      if (recv.k === 'class') cls = recv.name;
      else if (recv.k === 'inst' && !recv.model && facts.hasClass(recv.name)) cls = recv.name;
      if (!cls) continue;
      const to = gdscriptSpelling(facts, cls, n.name);
      if (!to) continue;
      const weak = !!(recv.weak || recv.fromPath);
      ctx.report(rule, {
        s: n.nameTok.s, e: n.nameTok.e,
        confidence: weak ? 'medium' : 'high',
        message: `${tick(n.name)} is the C# spelling; GDScript calls it ${tick(to)} on ${tick(cls)}.`,
        fix: { tier: 'auto', note: `Rename to ${to}.`, edits: [{ s: n.nameTok.s, e: n.nameTok.e, text: to }] },
        facts: { from: n.name, to, class: cls },
      });
    }
    // Bare calls on self: GetNode("Player"), QueueFree().
    for (const n of ctx.nodes('Name')) {
      if (!PASCAL.test(n.name) || n._ref?.kind !== 'unknown' || n._ref.incomplete) continue;
      if (ctx.project.declared.has(n.name) || ctx.project.classNames.has(n.name)) continue;
      const native = ctx.resolver.chain(ctx.model).native;
      if (!native) continue;
      const to = gdscriptSpelling(facts, native, n.name);
      if (!to) continue;
      ctx.report(rule, {
        s: n.s, e: n.e,
        message: `${tick(n.name)} is the C# spelling; GDScript calls it ${tick(to)}.`,
        fix: { tier: 'auto', note: `Rename to ${to}.`, edits: [{ s: n.s, e: n.e, text: to }] },
        facts: { from: n.name, to, class: native },
      });
    }
  },
});
