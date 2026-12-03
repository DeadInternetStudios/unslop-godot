// Rules register themselves here. A rule is plain data plus one function:
//
//   defineRule({
//     id: 'D002', family: 'D', title: '...', severity: 'warning',
//     confidence: 'high', tier: 'review', summary: '...', why: '...',
//     check(ctx) { ctx.report(rule, { node, message, fix }) },
//   });
//
// `severity` is error | warning | advisory (E / W / A in the catalog).
// `check` reads a script, `checkScene` a .tscn or .tres, `checkShader` a .gdshader and `checkProject`
// the whole project.
// `tier` is auto | review | manual: who may apply the fix.
// `confidence` is high | medium | context | judgment.
// `why` is what the scan prints under a finding, so the first paragraph says what breaks in words
// a beginner can follow, in at most WHY_LIMIT characters. Measurements and the limits of the rule
// go after a blank line: `rule.detail` holds them, and `explain` and the catalog show them.
// `needsConfig: true` says that the rule judges the code by what project.godot holds (the input map, the main scene). While
// project.godot cannot be read, what is missing from it is not the person's mistake, so such a rule stays out of the scan.
// `cascades: true` says that the fix can uncover more findings of the same rule further down
// (`var a := n` becomes `var a = n`, and a later `var z := a` is now refused). `fix` judges such a
// rule by where the passes end up, not by each pass.

const REGISTRY = new Map();

export const WHY_LIMIT = 480;

const SEVERITIES = new Set(['error', 'warning', 'advisory']);
const TIERS = new Set(['auto', 'review', 'manual', 'none']);
const CONFIDENCE = new Set(['high', 'medium', 'context', 'judgment']);

export function defineRule(def) {
  for (const key of ['id', 'family', 'title', 'severity', 'confidence', 'tier', 'summary']) {
    if (!def[key]) throw new Error(`rule ${def.id ?? '?'} is missing ${key}`);
  }
  if (!SEVERITIES.has(def.severity)) throw new Error(`rule ${def.id}: bad severity ${def.severity}`);
  if (!TIERS.has(def.tier)) throw new Error(`rule ${def.id}: bad tier ${def.tier}`);
  if (!CONFIDENCE.has(def.confidence)) throw new Error(`rule ${def.id}: bad confidence ${def.confidence}`);
  if (!['check', 'checkScene', 'checkShader', 'checkProject'].some((k) => typeof def[k] === 'function')) throw new Error(`rule ${def.id} has no check`);
  if (REGISTRY.has(def.id)) throw new Error(`duplicate rule id ${def.id}`);
  const [why, ...more] = String(def.why ?? '').split(/\n[ \t]*\n/);
  const rule = { slug: def.id.toLowerCase(), languages: ['gdscript'], scope: 'script', ...def, why: def.why === undefined ? undefined : why.trim(), detail: more.join('\n\n').trim() || null };
  REGISTRY.set(rule.id, rule);
  return rule;
}

export function allRules() {
  return [...REGISTRY.values()].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

export function getRule(id) {
  return REGISTRY.get(id) ?? null;
}

/** Match a rule id against a pattern such as "V010", "V*", or "D00?". */
export function idMatches(pattern, id) {
  if (pattern === id) return true;
  if (!/[*?]/.test(pattern)) return false;
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
  return re.test(id);
}
