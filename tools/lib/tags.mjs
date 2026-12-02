// The stable tags of godotengine/godot that the facts are built from.
//
// The list lives in tools/data/stable-tags.json, oldest first. tools/watch.mjs is the only thing
// that writes it, and every generator reads it, so a new release is one machine-made change
// and not four typed ones.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TAGS_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'stable-tags.json');

const STABLE = /^4\.(\d+)(?:\.(\d+))?-stable$/;
const ANY_STABLE = /^(\d+)\.\d+(?:\.\d+)?-stable$/;

/** `{ tag, id, minor, parts }` for a stable 4.x tag such as `4.5.2-stable`, or null. `4.3-stable` is id `4.3`, minor `4.3`. */
export function parseTag(tag) {
  const m = STABLE.exec(String(tag));
  if (!m) return null;
  const patch = m[2] === undefined ? 0 : Number(m[2]);
  return {
    tag,
    id: tag.replace(/-stable$/, ''),
    minor: `4.${Number(m[1])}`,
    parts: [4, Number(m[1]), patch],
  };
}

export function compareTags(a, b) {
  const x = parseTag(a)?.parts;
  const y = parseTag(b)?.parts;
  if (!x || !y) throw new Error(`not a stable 4.x tag: ${x ? b : a}`);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Unique, oldest first. Throws on anything that is not a stable 4.x tag. */
export function sortTags(tags) {
  return [...new Set(tags)].sort(compareTags);
}

export function readStableTags(file = TAGS_FILE) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data.tags) || !data.tags.length) throw new Error(`${file} has no "tags" list`);
  return sortTags(data.tags);
}

export function writeStableTags(tags, file = TAGS_FILE) {
  const body = {
    about: 'The stable tags of godotengine/godot that the facts are built from, oldest first. tools/watch.mjs adds new ones; nothing else writes this file.',
    tags: sortTags(tags),
  };
  writeFileSync(file, `${JSON.stringify(body, null, 1)}\n`);
}

/** The newest patch release of every minor version, oldest minor first. */
export function lastOfEachMinor(tags) {
  const best = new Map();
  for (const tag of sortTags(tags)) best.set(parseTag(tag).minor, tag);
  return [...best.values()];
}

export function newestTag(tags) {
  return sortTags(tags).at(-1);
}

/** Tag names from `git ls-remote --tags` output (lines of `<sha> TAB refs/tags/<name>`; peeled `^{}` lines are skipped). */
export function parseLsRemote(text) {
  const names = [];
  for (const line of String(text).split('\n')) {
    const m = /^[0-9a-f]{7,64}\s+refs\/tags\/(\S+)$/.exec(line.trim());
    if (m && !m[1].endsWith('^{}')) names.push(m[1]);
  }
  return names;
}

/**
 * What the remote has that the list does not. `fresh` are stable 4.x tags in order; `ignored` are
 * stable tags of another major version, which this tool does not know how to read.
 */
export function compareWithRemote(known, remoteNames) {
  const have = new Set(known);
  const fresh = [];
  const ignored = [];
  for (const name of remoteNames) {
    if (parseTag(name)) {
      if (!have.has(name)) fresh.push(name);
    } else if (ANY_STABLE.test(name) && Number(ANY_STABLE.exec(name)[1]) > 4) {
      ignored.push(name);
    }
  }
  return { fresh: sortTags(fresh), ignored: [...new Set(ignored)].sort() };
}

/** The command line every generator shares: `--tags a,b` or bare tags, and `--out dir`. `tags` is null when none were given. */
export function parseBuildArgs(argv) {
  const opts = { tags: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tags') (opts.tags ??= []).push(...String(argv[++i] ?? '').split(',').map((t) => t.trim()).filter(Boolean));
    else if (a === '--out') {
      if (argv[i + 1] === undefined) throw new Error('--out needs a folder');
      opts.out = resolve(argv[++i]);
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else (opts.tags ??= []).push(a);
  }
  return opts;
}
