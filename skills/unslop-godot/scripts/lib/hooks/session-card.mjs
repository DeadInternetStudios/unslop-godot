// The card a session starts with: which Godot project this is, which version it targets, and how
// to check a name before using it. It is paid for on every session, so it stays under 700 bytes
// and says nothing at all outside a Godot project. Each command is written out whole, so that
// it can be run as it stands.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { readProject } from '../project/godot-config.mjs';
import { readUnslopConfig } from '../project/unslop-config.mjs';
import { DEFAULT_FACTS_DIR } from '../facts.mjs';

const UP = 4;
const DOWN = 3;
// A vendored plugin ships its own demo project.godot; a build folder holds exports.
const SKIP = new Set(['addons', 'node_modules', 'build', 'dist', 'export', 'exports']);

/** The project folders under `start`, shallowest first, in path order. */
function below(start, depth) {
  const found = [];
  let level = [start];
  for (let d = 0; d < depth && level.length; d++) {
    const next = [];
    for (const dir of level) {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
        const sub = join(dir, entry.name);
        if (existsSync(join(sub, 'project.godot'))) found.push(sub);
        else next.push(sub);
      }
    }
    level = next;
  }
  return found;
}

/**
 * The Godot project a session in `cwd` is about: the folder itself or one of the four above it,
 * else the shallowest one within three levels below. `others` counts the other projects found below.
 */
export function projectNear(cwd) {
  let dir = resolve(cwd);
  for (let i = 0; i <= UP; i++) {
    if (existsSync(join(dir, 'project.godot'))) return { root: dir, others: 0 };
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  const down = below(resolve(cwd), DOWN);
  return down.length ? { root: down[0], others: down.length - 1 } : null;
}

const BYTES = 700;

/**
 * The text of the card, or null: nothing to say outside a project, and nothing when the project's
 * .unslop.toml turns the hook off. `command` is how to run the tool.
 */
export function sessionCard(cwd, command) {
  const found = projectNear(cwd);
  if (!found) return null;
  let config = null;
  try {
    config = readUnslopConfig(found.root);
  } catch {
    // a broken .unslop.toml is for the scan to explain
  }
  if (config?.hook === 'off') return null;
  let project;
  try {
    project = readProject(readFileSync(join(found.root, 'project.godot'), 'utf8'));
  } catch {
    return null;
  }
  const name = project.name ? ` "${project.name.slice(0, 40)}"` : '';
  const more = found.others ? ` (${found.others} more below)` : '';
  let range = '';
  try {
    const { versions } = JSON.parse(readFileSync(join(DEFAULT_FACTS_DIR, 'manifest.json'), 'utf8'));
    range = ` Facts cover Godot ${versions[0].id} to ${versions.at(-1).id}.`;
  } catch {
    // the manifest is bundled; if it cannot be read the card still helps
  }
  const where = found.root === resolve(cwd) ? '' : ` at ${found.root.slice(-60)}`;
  const first = project.isGodot3
    ? `[unslop-godot] Godot 3 project${name}${where}${more} (config_version 4). Scan lists the Godot 3 names; do not port it unasked.`
    : `[unslop-godot] Godot project${name}${where}${more}: target ${project.version ?? 'newest'}${project.version ? ' (project.godot)' : ' (project.godot names none)'}.${range}`;
  const card = (cmd) => `${first}\nCheck a Godot name you are not sure of: ${cmd} lookup <Class.member>\nAfter you edit: ${cmd} scan --changed (not in git: ${cmd} scan --files <the files you edited>)`;
  const full = card(command);
  if (Buffer.byteLength(full) <= BYTES) return full;
  // A very long install path: name the tool and leave the path to SKILL.md.
  const short = card('unslop-godot');
  return Buffer.byteLength(short) <= BYTES ? short : `${short.slice(0, BYTES - 3)}...`;
}

