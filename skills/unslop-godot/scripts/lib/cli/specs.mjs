// The options each command takes. `parseArgs` refuses any other, and a test holds the help to this list:
// every option a command takes is in the help for that command, and every option the help lists for a
// command is one it takes. `flags` take no value, `known` take one, and `multi` take a comma list.
// `repeat` collects one whole value per occurrence, and `once` limits a known option to one use.
// `hidden` options are taken but not listed: `facts --update` answers that this copy downloads nothing.
// `max` is how many words (a path, a stamp) the command takes besides its options, and `takes` says so in the
// refusal of one word more. Without `max` any number is fine: `lookup` and `explain` take a list of names.
// `--no-color` and `--color` belong to every command, so they are not repeated here.

export const SPECS = {
  new: { flags: ['json', 'dry_run'], known: [], max: 1, takes: 'one folder' },
  scan: { flags: ['json', 'verbose', 'short', 'preview', 'all', 'changed'], multi: ['only', 'rules', 'skip', 'files'], known: ['godot', 'project', 'min_confidence', 'fail_on', 'width'], max: 1, takes: 'one path' },
  upgrade: { flags: ['json', 'engine'], known: ['from', 'to', 'project', 'fail_on'], max: 1, takes: 'one path' },
  fix: { flags: ['dry_run', 'allow_dirty', 'backup', 'json'], multi: ['only', 'rules', 'skip', 'tier', 'files'], known: ['godot', 'project'], max: 1, takes: 'one path' },
  check: { flags: ['json', 'strict', 'deep'], multi: ['files'], known: ['binary', 'timeout', 'godot', 'project'], max: 1, takes: 'one path' },
  probe: { flags: ['json'], multi: ['fps', 'ticks', 'track'], known: ['scene', 'seconds', 'actions', 'fail_on', 'raw', 'binary', 'timeout', 'godot', 'project'], max: 1, takes: 'one path' },
  playtest: { flags: ['json'], known: ['project', 'scene', 'godot', 'binary', 'timeout', 'plan'], repeat: ['step'], once: ['plan'], max: 1, takes: 'one path' },
  report: { flags: ['json', 'keep'], known: ['limit', 'godot', 'project'], max: 1, takes: 'one path' },
  backup: { flags: [], known: ['project'], max: 1, takes: 'one path' },
  restore: { flags: ['list'], known: ['project'], max: 2, takes: 'a backup stamp and a path' },
  rules: { flags: ['json', 'all'], multi: ['status', 'family'], known: [], max: 0, takes: 'no arguments' },
  explain: { flags: ['json'], known: ['log', 'project', 'godot'] },
  lookup: { flags: ['json'], known: ['godot', 'project'] },
  facts: { flags: ['json', 'update'], hidden: ['update'], known: ['godot', 'project'] },
  version: { flags: ['json'], known: ['godot', 'project', 'binary'], max: 1, takes: 'one path' },
  init: { flags: ['copy', 'update', 'claude', 'cursor', 'codex', 'mcp', 'dry_run', 'json'], known: ['workspace', 'project'], max: 1, takes: 'one path' },
  doctor: { flags: ['json'], known: ['godot', 'project', 'binary'], max: 1, takes: 'one path' },
  mcp: { flags: ['list'], known: [], max: 0, takes: 'no arguments' },
  hook: { flags: [], known: ['host'], max: 1, takes: 'one event' },
};

for (const [command, spec] of Object.entries(SPECS)) spec.command = command; // the refusal names the command

/** `min_confidence` as the person types it. */
export const dashed = (key) => `--${key.replace(/_/g, '-')}`;

/** Every option a command takes and lists, as typed (`--dry-run`), without the two that every command takes. */
export function optionsOf(command) {
  const spec = SPECS[command];
  const keys = [...spec.flags, ...(spec.multi ?? []), ...(spec.repeat ?? []), ...spec.known].filter((k) => !spec.hidden?.includes(k));
  return [...new Set(keys)].map(dashed);
}
