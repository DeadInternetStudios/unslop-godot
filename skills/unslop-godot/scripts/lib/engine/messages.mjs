// What an engine message means in this tool's terms.
//
// The engine says "Identifier "get_gravity" not declared in the current scope". Whether that is a
// Godot 3 name (V003), an API that arrived after the project's version (V010), one that is gone
// (V011) or a made-up one (A001) is a question for the facts, so the answer starts with the
// message and ends with a lookup. Messages that need no lookup (`Cannot infer the type of`)
// map straight to a rule.
//
// Only rules that exist are named. A message about a rule this tool does not have yet stays
// unmapped (`rule: null`) and is shown as the engine said it.

import { lookup } from '../lookup.mjs';
import { compareVersions } from '../facts.mjs';
import { getRule } from '../rules/registry.mjs';

const GODOT3_RULE = { class: 'V001', builtin_type: 'V001', function: 'V003', property: 'V004', enum: 'V006', color: 'V006', signal: 'V003' };

// Each row: the message, the rule it points at, or the name it is about.
export const PATTERNS = [
  { re: /^Cannot infer the type of "[^"]+" (?:variable|constant)/, rule: 'T001' },
  { re: /^The (?:variable|constant|parameter) type is being inferred from a Variant value/, rule: 'T001' },
  { re: /^Mixed use of tabs and spaces for indentation/, rule: 'T013' },
  { re: /^Used (?:space|tab) character for indentation instead of (?:tab|space) as used before in the file/, rule: 'T013' },
  { re: /^The function signature doesn't match the parent/, rule: 'T012' },
  { re: /^Too (?:many|few) arguments for "move_and_slide\(\)"/, rule: 'V005' },
  { re: /^Too (?:many|few) arguments for "[^"]+\(\)" call/, rule: 'A002' },
  { re: /^The default value (?:is using|uses) "[^"]*" which won't return nodes in the scene tree before "_ready\(\)" is called/, rule: 'T003' },
  { re: /^"@onready" will set the default value after "@export" takes effect/, rule: 'T004' },
  { re: /^Member "[^"]+" redefined \(original in native class/, rule: 'T009' },
  { re: /^The member "[^"]+" already exists in parent class/, rule: 'T009' },
  { re: /^The method "[^"]+\(\)" overrides a method from native class/, rule: 'T019' },
  { re: /^Identifier "(\w+)" not declared in the current scope/, name: 1 },
  { re: /^(?:Compile Error: )?Identifier not found: (\w+)/, name: 1 },
  { re: /^Function "(\w+)\(\)" not found in base "?(\w+(?:\.\w+)*)/, name: 1, base: 2 },
  { re: /^Static function "(\w+)\(\)" not found in base "?(\w+(?:\.\w+)*)/, name: 1, base: 2 },
  { re: /^Cannot find (?:member|property) "(\w+)" in base "?(\w+(?:\.\w+)*)/, name: 1, base: 2 },
  { re: /^Could not find type "(\w+)" in the current scope/, name: 1, type: true },
  { re: /^Could not find base class "(\w+)"/, name: 1, type: true },
  { re: /^Resource file not found:/, rule: 'F002' },
  { re: /^Parent path .* has vanished/, rule: 'F001' },
  { re: /cannot be created\. A placeholder will be created instead/, rule: 'V008' },
  { re: /^Preload file .* does not exist/, rule: 'R012' },
  { re: /^Node not found: /, rule: 'R003' },
  { re: /^The InputMap action ".*" doesn't exist/, rule: 'R002' },
];

// Godot 4.4 and 4.6 tell an indentation fault at the end of the line before it (the last line with
// code before the faulty one, so a blank line or a comment between them makes the gap bigger).
// 4.2, 4.7 and 4.8 tell it on the faulty line (tools/engine-messages.mjs, docs/phase0.md section 3g).
const NAMED_EARLY = [
  /^Mixed use of tabs and spaces for indentation/,
  /^Used (?:space|tab) character for indentation instead of (?:tab|space) as used before in the file/,
];

/** Can the engine have named a line before the one at fault for this message? */
export function mayNameLineEarly(message) {
  return NAMED_EARLY.some((re) => re.test(message));
}

/** The rule for a name the engine did not know, judged by the facts for the project's version. */
export function ruleForName(name, facts, { type = false } = {}) {
  const r = lookup(name, { facts });
  if (r.kind === 'godot3') {
    const kind = r.godot3?.[0]?.kind;
    if (kind && GODOT3_RULE[kind]) return GODOT3_RULE[kind];
    return /keyword/.test(r.sentence) ? 'V002' : 'V003';
  }
  if (r.found && r.existsInTarget === false && r.removedIn) return 'V011';
  if (r.found && r.existsInTarget === false && r.addedIn && compareVersions(r.addedIn, facts.target.minor) > 0) return 'V010';
  if (!r.found && type) return null;
  return 'A001';
}

/**
 * The rule for a member the engine did not find on `cls` (an engine class): newer than the
 * project's version (V010), gone by it (V011), or a Godot 3 name or a made-up one (as ruleForName
 * says). A member the facts have at the project's version is the engine and the facts disagreeing,
 * which is no rule's business.
 */
export function ruleForMember(cls, name, facts) {
  const h = facts.history(`${cls}.${name}`);
  if (h.known) {
    if (h.presentAtTarget) return null;
    if (h.firstIndex > facts.index) return 'V010';
    if (h.lastIndex < facts.index) return 'V011';
  }
  return ruleForName(name, facts);
}

/**
 * Is `name` known to the Godot version at `idx` of the facts: a class, a global function or enum,
 * or a member? With `base` (an engine class) the member must be on that class or one it extends;
 * without it, on any class.
 */
export function knownAt(facts, name, idx, { base = null } = {}) {
  const ran = (symbol) => {
    const h = facts.history(symbol);
    return h.known && h.firstIndex <= idx && idx <= h.lastIndex;
  };
  if (ran(name) || ran(`@GDScript.${name}`) || ran(`@GlobalScope.${name}`)) return true;
  return base ? !!facts.resolve(base, name, { idx }) : facts.memberExists(name, idx);
}

/**
 * @param options  `facts` for the project's version; `resolveBase()` gives the engine class a
 *   script's `self` stands for (what its chain of `extends` ends in), when the caller knows;
 *   `patterns` replaces the table (tests only)
 * @returns {{ rule: string|null, name: string|null, cls: string|null }} the rule the message
 *   belongs to, the name it is about (for messages that name an identifier) and the engine class
 *   the engine looked in, when that is known
 */
export function classifyMessage(message, { facts, resolveBase = null, patterns = PATTERNS } = {}) {
  for (const p of patterns) {
    const m = p.re.exec(message);
    if (!m) continue;
    if (p.rule) return { rule: getRule(p.rule) ? p.rule : null, name: null, cls: null };
    const name = m[p.name];
    const base = p.base ? m[p.base] : null;
    const cls = !base ? null : base === 'self' ? (resolveBase?.() ?? null) : facts?.hasClass(base) ? base : null;
    let rule = null;
    if (facts) rule = cls ? ruleForMember(cls, name, facts) : ruleForName(name, facts, { type: !!p.type });
    return { rule: rule && getRule(rule) ? rule : null, name, cls };
  }
  return { rule: null, name: null, cls: null };
}
