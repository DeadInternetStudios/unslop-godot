// `override.cfg`: settings the engine reads on top of project.godot. `check --strict` writes
// one into the throw-away copy it runs the engine on (never into the project) to turn on the
// warnings that find what the default settings hide.
//
// What they find: `var n: Node = get_node("A")` then `n.health` is accepted by default, because
// the engine only learns at run time that Node has no `health`. With `unsafe_property_access`
// on, the same line is a warning. The warnings are off by default because untyped code would
// trip them all the time, but they never fire on a value whose type is unknown, only on one
// whose type the engine knows and which lacks the member.

import { LEVEL_NUMBER, settingKey, warningsAt } from '../warnings.mjs';

/** Warnings `--strict` turns on, and the level each gets. Names the version lacks are left out. */
export const STRICT_LEVELS = [
  ['UNSAFE_PROPERTY_ACCESS', 'warn'],
  ['UNSAFE_METHOD_ACCESS', 'warn'],
  ['UNSAFE_CALL_ARGUMENT', 'warn'],
  ['REDUNDANT_AWAIT', 'warn'],
  ['MISSING_AWAIT', 'warn'],
  ['CONFUSABLE_CAPTURE_REASSIGNMENT', 'warn'],
  ['CONFUSABLE_TEMPORARY_MODIFICATION', 'warn'],
];

/** The `[debug]` entries for a version: `[{ key, level }]` for the warnings that exist there. */
export function strictEntries(minor) {
  const { levels } = warningsAt(minor);
  return STRICT_LEVELS.filter(([name]) => name in levels).map(([name, level]) => ({ name, key: settingKey(name), level }));
}

const SECTION = /^\s*\[([^\]]+)\]\s*$/;

/**
 * `existing` is the text of an override.cfg that is already there ('' when none). The entries are
 * added to its `[debug]` section, and a key the file already sets is left as the owner wrote it.
 */
export function mergeOverride(existing, entries) {
  const lines = existing.length ? existing.replace(/\r\n/g, '\n').split('\n') : [];
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const debugAt = lines.findIndex((l) => SECTION.exec(l)?.[1] === 'debug');
  const set = new Set();
  let end = lines.length;
  if (debugAt !== -1) {
    end = lines.findIndex((l, i) => i > debugAt && SECTION.test(l));
    if (end === -1) end = lines.length;
    for (const l of lines.slice(debugAt + 1, end)) {
      const m = /^\s*([^;=\s][^=]*?)\s*=/.exec(l);
      if (m) set.add(m[1]);
    }
  }
  const add = entries.filter((e) => !set.has(e.key)).map((e) => `${e.key}=${LEVEL_NUMBER[e.level]}`);
  if (!add.length) return `${lines.join('\n')}${lines.length ? '\n' : ''}`;
  if (debugAt === -1) {
    return `${[...lines, ...(lines.length ? [''] : []), '[debug]', '', ...add].join('\n')}\n`;
  }
  // Keep the blank line that separates this section from the next one.
  let at = end;
  while (at > debugAt + 1 && lines[at - 1].trim() === '') at--;
  return `${[...lines.slice(0, at), ...add, ...lines.slice(at)].join('\n')}\n`;
}
