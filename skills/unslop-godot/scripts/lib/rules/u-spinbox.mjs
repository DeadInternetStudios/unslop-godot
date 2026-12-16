// tools/probes/spinbox-format.gd on 4.8: "%d%", "{value} ms", "%%" and
// "%s / %s" display <Invalid>. "%d%%" and "%05.2f%%" display percentages.
import { defineRule } from './registry.mjs';
import { classDocsUrl, receiverOf } from './util.mjs';

// SpinBox supplies one value. Count familiar single-argument conversions and
// escaped percent signs. Leave unfamiliar syntax and computed widths alone.
function problem(text) {
  let count = 0;
  let trailing = false;
  const conversion = /%[-+]*\d*(?:\.\d+)?[dsfxXo]/y;
  for (let i = text.indexOf('%'); i >= 0; i = text.indexOf('%', i)) {
    if (i === text.length - 1) { trailing = true; break; }
    if (text[i + 1] === '%') { i += 2; continue; }
    conversion.lastIndex = i;
    if (!conversion.test(text)) return null;
    count++;
    i = conversion.lastIndex;
  }
  if (count > 1) return 'multiple';
  if (!count) return 'missing';
  return trailing ? 'percent' : null;
}

function inspect(ctx, rule, value) {
  // Plain literals only. An escape can encode a percent or a closing quote.
  const text = /^(["'])([^"'\\\r\n]+)\1$/.exec(ctx.text(value))?.[2];
  if (!text || (!text.includes('%') && !/\{\w*\}/.test(text))) return;
  const issue = problem(text);
  if (!issue) return;
  const edit = issue === 'percent';
  const at = value.e - 1;
  const reason = edit ? 'ends with a single percent sign' : issue === 'missing' ? 'has no value placeholder' : 'asks for more than one value';
  ctx.report(rule, {
    node: value,
    message: `This SpinBox format ${reason}. Godot displays \`<Invalid>\` instead of the number.`,
    fix: edit
      ? { tier: 'review', note: 'Use `%%` for the final percent sign.', edits: [{ s: at, e: at, text: '%' }] }
      : { tier: 'manual', note: 'Use one placeholder, such as `"%s ms"` or `"%.2f%%"`. Clear the format to use the default display.' },
    facts: { symbol: 'SpinBox.format', issue },
    docs: [classDocsUrl(ctx.target, 'SpinBox', 'class-spinbox-property-format')],
  });
}

function spinBox(ctx, member) {
  const hit = member._hit ?? member._ref?.hit;
  if (hit?.source) return hit.source === 'native' && hit.owner === 'SpinBox';
  return member.type === 'Attr' && receiverOf(ctx, member.obj, (name) => name === 'SpinBox');
}

defineRule({
  id: 'U011',
  family: 'U',
  title: 'Invalid SpinBox format',
  severity: 'warning',
  confidence: 'high',
  tier: 'review',
  languages: ['gdscript', 'scene'],
  summary: 'A SpinBox format uses braces instead of a placeholder, asks for multiple values, or leaves a trailing percent sign unescaped.',
  why: 'Godot 4.8 passes one value to SpinBox.format. Use %s for the normal display, %d for an integer or %.2f for two decimal places. A literal percent sign takes two percent signs. An invalid format can load successfully and leave the player looking at <Invalid>.\n\nOnly a single trailing percent sign after one recognized conversion gets a review patch. Translation keys, expressions and unfamiliar conversions need a separate check.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3 || !ctx.file.src.includes('format') || !ctx.facts.resolve('SpinBox', 'format')) return;
    if (ctx.nodes('Assign').some((n) => n.target.name === 'format_auto_translate_mode') ||
        ctx.nodes('Call').some((n) => n.callee.name === 'set_format_auto_translate_mode')) return;
    for (const { target, value, op } of ctx.nodes('Assign')) {
      if (op === '=' && target.name === 'format' && value.kind === 'string' && spinBox(ctx, target)) inspect(ctx, rule, value);
    }
    for (const { callee, args } of ctx.nodes('Call')) {
      if (callee.name === 'set_format' && args.length === 1 && args[0].kind === 'string' && spinBox(ctx, callee)) inspect(ctx, rule, args[0]);
    }
  },
  checkScene(ctx, rule) {
    if (ctx.project.config.isGodot3 || !ctx.file.isScene || !ctx.facts.resolve('SpinBox', 'format')) return;
    for (const node of ctx.file.parsed.nodes) {
      if (node.type !== 'SpinBox' || node.instance) continue;
      const mode = node.props.get('format_auto_translate_mode');
      if (mode && mode.raw !== '2') continue;
      const prop = node.props.get('format');
      if (prop) inspect(ctx, rule, prop);
    }
  },
});
