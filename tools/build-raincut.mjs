#!/usr/bin/env node
// The source archive uses exactly the starter shipped inside the skill. Native
// and Web exports run on an isolated copy and need local Godot 4.8 templates.
import { mkdirSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { skillEntries, zip } from './build-skill.mjs';
import { offlineGame } from './raincut/offline.mjs';
import { findGodotBinaries, isolatedEnv, makeSandbox, runGodot } from '../skills/unslop-godot/scripts/lib/engine/oracle.mjs';

const tools = dirname(fileURLToPath(import.meta.url));
const root = dirname(tools);
const game = join(root, 'skills/unslop-godot/assets/raincut');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

export function sourceArchive() {
  const prefix = 'unslop-godot/assets/raincut/';
  const entries = skillEntries().filter(({ name }) => name.startsWith(prefix));
  if (!entries.some(({ name }) => name === prefix + 'project.godot')) throw new Error('Missing Raincut starter');
  return zip(entries.map((entry) => ({ ...entry, name: 'Raincut/' + entry.name.slice(prefix.length) })));
}

// Keep the signed bundle intact. Place the notices beside the app and preserve
// executable bits when writing the ZIP, just as the skill packer does for its CLI.
export function appArchive(folder, notices) {
  const entries = [{ name: 'Licenses.txt', data: Buffer.from(notices), mode: 0o100644 }];
  const visit = (dir) => {
    for (const file of readdirSync(join(folder, dir), { withFileTypes: true })) {
      const name = dir + '/' + file.name;
      if (file.isDirectory()) visit(name);
      else if (file.isFile()) {
        const path = join(folder, name);
        const mode = statSync(path).mode & 0o111 ? 0o100755 : 0o100644;
        entries.push({ name, data: readFileSync(path), mode });
      } else throw new Error('Unsupported app bundle entry ' + name);
    }
  };
  visit('Raincut.app');
  if (!entries.some((e) => e.name === 'Raincut.app/Contents/MacOS/Raincut' && e.mode === 0o100755)
    || !entries.some((e) => e.name === 'Raincut.app/Contents/_CodeSignature/CodeResources')) {
    throw new Error('Incomplete Mac export. Check the executable and ad hoc signature.');
  }
  return zip(entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function templates(env) {
  let base = env.XDG_DATA_HOME || join(env.HOME, '.local', 'share');
  if (process.platform === 'win32') base = env.APPDATA;
  if (process.platform === 'darwin') base = join(env.HOME, 'Library', 'Application Support');
  return join(base, process.platform === 'linux' ? 'godot' : 'Godot', 'export_templates');
}

async function exportsFor(output, options) {
  if (options.macos && process.platform !== 'darwin') throw new Error('The Raincut app packager requires macOS.');
  const engine = findGodotBinaries({ explicit: options.binary, search: !options.binary })
    .find((bin) => (!options.binary || bin.path === options.binary) && bin.version === '4.8' && bin.channel === 'stable');
  if (!engine) throw new Error('Point --binary at Godot 4.8 stable.');
  const installed = options.templates || join(templates({ ...process.env, HOME: homedir() }), '4.8.stable');
  const target = realpathSync(installed);
  const box = makeSandbox(game);
  try {
    const home = join(box.dir, 'home');
    const env = isolatedEnv(home);
    const templateFolder = templates(env);
    mkdirSync(templateFolder, { recursive: true });
    symlinkSync(target, join(templateFolder, '4.8.stable'), 'junction');
    const run = async (...args) => {
      const result = await runGodot(resolve(engine.path), ['--path', box.root, ...args], {
        cwd: box.root, env, isolate: false, timeoutMs: 480_000,
      });
      if (result.code !== 0 || /(?:^|\n)(?:SCRIPT )?ERROR:/.test(result.out)) throw new Error(result.out || 'Godot export failed');
    };
    await run('--import');
    const engineText = join(box.dir, 'Godot.txt');
    await run('--script', join(tools, 'raincut/notices.gd'), '--', engineText);
    const notices = [
      'Raincut', readFileSync(join(game, 'LICENSE'), 'utf8'),
      'Wet Pixels', readFileSync(join(game, 'addons/wet_pixels/LICENSE'), 'utf8'),
      readFileSync(engineText, 'utf8'),
    ].join('\n\n');
    if (options.macos) {
      const folder = join(box.dir, 'mac');
      mkdirSync(folder);
      await run('--export-release', 'macOS', join(folder, 'Raincut.app'));
      writeFileSync(join(output, 'Raincut-macOS.zip'), appArchive(folder, notices));
    }
    if (options.web) {
      const folder = join(box.dir, 'web');
      mkdirSync(folder);
      await run('--export-release', 'Web', join(folder, 'index.html'));
      writeFileSync(join(output, 'Raincut.html'), offlineGame(folder, notices));
    }
  } finally {
    box.cleanup();
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    out: { type: 'string' }, binary: { type: 'string' }, templates: { type: 'string' },
    web: { type: 'boolean' }, macos: { type: 'boolean' },
  } });
  const dest = resolve(values.out ?? join(root, 'dist', 'v' + version));
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, 'Raincut-source.zip'), sourceArchive());
  if (values.web || values.macos) await exportsFor(dest, values);
  console.log('Built Raincut in ' + dest);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
