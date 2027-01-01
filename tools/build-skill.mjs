#!/usr/bin/env node
// Packs the skill into dist/unslop-godot.skill: a zip file that holds the folder `unslop-godot/`.
// Upload it where an app asks for a skill file, or unzip it into any folder an agent reads skills from.
//
//   node tools/build-skill.mjs [--out <file>]
//
// Nothing but Node's own modules is used. The same files always give the same bytes: names are
// sorted, every time stamp is 1980-01-01, and nothing random goes in.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL_NAME = 'unslop-godot';
export const SKILL_DIR = join(ROOT, 'skills', SKILL_NAME);
export const DEFAULT_OUT = join(ROOT, 'dist', `${SKILL_NAME}.skill`);

// What a machine leaves in a folder is not part of the skill.
const LEFT_BEHIND = new Set(['.DS_Store', 'Thumbs.db', 'node_modules', '.git', '.unslop', '.godot', '.import', '.mono']);
const LEFT_BEHIND_SUFFIX = ['.log', '.tmp', '~'];

/** Every file the skill is made of, as `{ name, data, mode }`, in the order they are written. */
export function skillEntries({ skill = SKILL_DIR, license = join(ROOT, 'LICENSE') } = {}) {
  const entries = [];
  const walk = (dir) => {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (LEFT_BEHIND.has(item.name) || LEFT_BEHIND_SUFFIX.some((s) => item.name.endsWith(s))) continue;
      const full = join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) {
        const path = relative(skill, full).split(sep).join('/');
        // Windows checkouts have no Unix execute bits. The CLI must run wherever the zip was built.
        const mode = path === 'scripts/unslop.mjs' ? 0o100755 : 0o100644;
        entries.push({ name: `${SKILL_NAME}/${path}`, data: readFileSync(full), mode });
      }
    }
  };
  walk(skill);
  try {
    entries.push({ name: `${SKILL_NAME}/LICENSE`, data: readFileSync(license), mode: 0o100644 });
  } catch {
    // a copy of the skill that was cut out of the repository has no licence file to add
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01, the first date the format can say

/** A zip file made of `entries`: UTF-8 names, deflate where it makes a file smaller, unix modes kept. */
export function zip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data, mode } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;
    const checksum = crc32(data) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBytes, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4); // made on unix, so the mode below means something
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(DOS_TIME, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(checksum, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(((mode << 16) >>> 0), 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** Build the package and write it. Returns what was written, for a message. */
export function buildSkill({ out = DEFAULT_OUT, ...options } = {}) {
  const entries = skillEntries(options);
  const bytes = zip(entries);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, bytes);
  return { out, files: entries.length, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** The command line. Returns the exit code; `say` and `complain` default to the terminal. */
export function cli(argv, { say = (t) => process.stdout.write(t), complain = (t) => process.stderr.write(t), cwd = process.cwd() } = {}) {
  let out = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) out = resolve(cwd, argv[++i]);
    else {
      complain(argv[i] === '--out' ? 'build-skill: --out needs a file name\n' : `build-skill: I do not know "${argv[i]}". The only option is --out <file>.\n`);
      return 2;
    }
  }
  const built = buildSkill({ out });
  const path = (relative(cwd, built.out) || built.out).split(sep).join('/');
  say(`${path}: ${built.files} files, ${(built.bytes / 1024).toFixed(0)} KB, sha256 ${built.sha256.slice(0, 16)}\n`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = cli(process.argv.slice(2));
