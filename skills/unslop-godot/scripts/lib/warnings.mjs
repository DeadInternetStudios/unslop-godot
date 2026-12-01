// The GDScript warnings of each Godot version, from facts/warnings.json (built from the engine's
// gdscript_warning.h by tools/build-warnings.mjs). A warning has a name (UNUSED_VARIABLE), a
// setting (`debug/gdscript/warnings/unused_variable`) and a default level.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR, compareVersions } from './facts.mjs';

let loaded = null;

export function loadWarnings(dir = DEFAULT_FACTS_DIR) {
  if (loaded?.dir === dir) return loaded.data;
  const file = join(dir, 'warnings.json');
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { versions: [], levels: {} };
  loaded = { dir, data };
  return data;
}

/** The warnings of the nearest version the file covers (a newer Godot gets the newest table). */
export function warningsAt(minor, data = loadWarnings()) {
  if (!data.versions.length) return { version: null, exact: false, levels: {} };
  if (data.levels[minor]) return { version: minor, exact: true, levels: data.levels[minor] };
  const newer = !minor || compareVersions(minor, data.versions[data.versions.length - 1]) > 0;
  const version = newer ? data.versions[data.versions.length - 1] : data.versions[0];
  return { version, exact: false, levels: data.levels[version] };
}

/** `unused_variable` for UNUSED_VARIABLE: the key under `[debug]` in project.godot and override.cfg. */
export const settingKey = (name) => `gdscript/warnings/${name.toLowerCase()}`;

export const LEVEL_NUMBER = { ignore: 0, warn: 1, error: 2 };

/** Names of the warnings that are errors by default at a version: a script that trips one fails to load. */
export function errorsByDefault(minor) {
  return Object.entries(warningsAt(minor).levels).filter(([, level]) => level === 'error').map(([name]) => name);
}
