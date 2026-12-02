// The options each command takes. `parseArgs` refuses any other, and a test holds the help to this list:
// every option a command takes is in the help for that command, and every option the help lists for a
// command is one it takes. `flags` take no value, `known` take one, and `multi` take a comma list.
// `hidden` options are taken but not listed: `facts --update` answers that this copy downloads nothing.
// `--no-color` and `--color` belong to every command, so they are not repeated here.

export const SPECS = {
  scan: { flags: ['json', 'verbose', 'short', 'preview', 'all', 'changed'], multi: ['only', 'rules', 'skip', 'files'], known: ['godot', 'project', 'min_confidence', 'fail_on', 'width'] },
  fix: { flags: ['dry_run', 'allow_dirty', 'backup', 'json'], multi: ['only', 'rules', 'skip', 'tier', 'files'], known: ['godot', 'project'] },
  check: { flags: ['json', 'strict', 'deep'], multi: ['files'], known: ['binary', 'timeout', 'godot', 'project'] },
  probe: { flags: ['json'], multi: ['fps', 'ticks', 'track'], known: ['scene', 'seconds', 'actions', 'fail_on', 'raw', 'binary', 'timeout', 'godot', 'project'] },
  report: { flags: ['json', 'keep'], known: ['limit', 'godot', 'project'] },
  backup: { flags: [], known: ['project'] },
  restore: { flags: ['list'], known: ['project'] },
  rules: { flags: ['json', 'all'], multi: ['status', 'family'], known: [] },
  explain: { flags: ['json'], known: ['log', 'project', 'godot'] },
  lookup: { flags: ['json'], known: ['godot', 'project'] },
  facts: { flags: ['json', 'update'], hidden: ['update'], known: ['godot', 'project'] },
  version: { flags: ['json'], known: ['godot', 'project', 'binary'] },
  init: { flags: ['copy', 'update', 'claude', 'cursor', 'codex', 'mcp', 'dry_run', 'json'], known: ['workspace', 'project'] },
  doctor: { flags: ['json'], known: ['godot', 'project', 'binary'] },
  mcp: { flags: ['list'], known: [] },
  hook: { flags: [], known: ['host'] },
};

/** `min_confidence` as the person types it. */
export const dashed = (key) => `--${key.replace(/_/g, '-')}`;

/** Every option a command takes and lists, as typed (`--dry-run`), without the two that every command takes. */
export function optionsOf(command) {
  const spec = SPECS[command];
  const keys = [...spec.flags, ...(spec.multi ?? []), ...spec.known].filter((k) => !spec.hidden?.includes(k));
  return [...new Set(keys)].map(dashed);
}
