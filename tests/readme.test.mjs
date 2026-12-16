// The README is a promise: every command in it is a command, takes the flags it shows, and the
// output it prints is what the tool prints. These tests read the README and hold it to that.
// Commands that start an engine (`check`, `probe`, `version`, `doctor`) are checked against
// the help text only; the engine tests run them for real.

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { lib, ROOT, runCli, SKILL } from './helpers.mjs';

const { invocation } = await lib('cli/context.mjs');
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
const BARE = 'node skills/unslop-godot/scripts/unslop.mjs';

const blocks = [...readme.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map((m) => ({ lang: m[1], text: m[2] }));
const prose = readme.replace(/```[\s\S]*?```/g, '');

test('the README ships its artwork, two rows of project badges and the studio links', () => {
  const read = (file) => readFileSync(join(ROOT, file), 'utf8');
  const listing = JSON.parse(read('readme/github.json'));
  const topics = listing.tags.list.map(({ topic }) => topic);
  assert.equal(topics.length, 20);
  assert.equal(new Set(topics).size, topics.length);
  for (const topic of topics) assert.match(topic, /^[a-z0-9][a-z0-9-]{0,49}$/);
  for (const key of ['profile', 'engineer', 'skills', 'studio']) {
    assert.ok(prose.includes(`](${listing.links[key]})`), key);
  }
  const cover = JSON.parse(read('readme.spec.json')).blocks[0].props;
  assert.doesNotMatch(cover.tagline, /[.。．]\s*$/);
  assert.ok(prose.includes(`alt="${cover.name} · ${cover.tagline}"`));
  const pins = prose.split('\n<br>\n').map((row) =>
    [...row.matchAll(/src="readme\/pins\/([a-z]+)\.sm\.svg"/g)].map((match) => match[1])
  ).filter((row) => row.length);
  assert.deepEqual(pins, [['version', 'node', 'license'], ['rules', 'engines', 'godot']]);
  assert.ok(prose.includes(`alt="Version ${JSON.parse(read('package.json')).version}"`));
  const latest = JSON.parse(read('skills/unslop-godot/facts/manifest.json')).versions.at(-1).id;
  assert.ok(prose.includes(`alt="Godot ${latest}"`));
  assert.match(prose, /<a id="top"><\/a>/);
  assert.match(prose, /<a href="#top">\s*<img src="readme\/art\/star\.svg"/);
  for (const [, file] of prose.matchAll(/(?:src|srcset)="([^"]+)"/g)) {
    assert.ok(existsSync(join(ROOT, file)), file);
    if (!file.endsWith('.svg')) continue;
    for (const [, label] of read(file).matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)) {
      assert.doesNotMatch(label, /[.。．]\s*$/, file);
    }
  }
});

/** The text after the command name: `scan examples/slop-arena --short`, or null for any other line. */
function unslopCommand(text) {
  const t = text.trim();
  if (t.startsWith(`${BARE} `)) return t.slice(BARE.length + 1);
  if (t.startsWith('unslop ')) return t.slice('unslop '.length);
  return null;
}

const fromBlocks = blocks.filter((b) => b.lang === 'sh').flatMap((b) => b.text.split('\n')).map(unslopCommand).filter(Boolean);
const fromProse = [...prose.matchAll(/`([^`\n]+)`/g)].map((m) => unslopCommand(m[1])).filter(Boolean);
const commands = [...new Set([...fromBlocks, ...fromProse])].map((line) => line.split(/\s+/));

const help = (await runCli(['--help'])).out;
const known = new Set([...help.matchAll(/^  ([a-z]+)\b/gm)].map((m) => m[1]));
const flags = new Set(help.match(/--[a-z][a-z-]*/g));

test('the README has commands to hold it to', () => {
  assert.ok(fromBlocks.length >= 3, `${fromBlocks.length} commands in code blocks`);
  assert.ok(commands.length >= 10, `${commands.length} commands in all`);
});

test('every command in the README is a command, and every flag it shows is one the help lists', () => {
  for (const args of commands) {
    assert.ok(known.has(args[0]), `\`unslop ${args.join(' ')}\`: ${args[0]} is not in --help`);
    for (const flag of args.filter((a) => a.startsWith('--'))) assert.ok(flags.has(flag), `\`unslop ${args.join(' ')}\`: ${flag} is not in --help`);
  }
});

const RUNS_FREE = new Set(['scan', 'fix', 'explain', 'lookup', 'rules', 'facts', 'init', 'upgrade']);

test('the commands that need no engine run, on the demo or in a small project, and do not fail', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-readme-'));
  try {
    mkdirSync(join(dir, '.claude'));
    mkdirSync(join(dir, '.cursor'));
    writeFileSync(join(dir, 'project.godot'), 'config_version=5\n\n[application]\n\nconfig/name="readme"\nconfig/features=PackedStringArray("4.3")\n');
    // The log that `explain --log run.txt` reads.
    writeFileSync(join(dir, 'run.txt'), "SCRIPT ERROR: Invalid call. Nonexistent function 'instance' in base 'PackedScene'.\n          at: spawn (res://spawner.gd:5)\n");
    let ran = 0;
    for (const args of commands.filter((a) => RUNS_FREE.has(a[0]) && !a.includes('--engine'))) {
      if (args[0] === 'fix' || args[0] === 'init') assert.ok(args.includes('--dry-run'), `\`unslop ${args.join(' ')}\` writes: the README must show it with --dry-run`);
      const inRepo = args.some((a) => !a.startsWith('--') && existsSync(join(ROOT, a)));
      const r = await runCli(args, { cwd: inRepo ? ROOT : dir });
      assert.ok(r.code === 0 || (r.code === 1 && args[0] === 'scan'), `\`unslop ${args.join(' ')}\` exited ${r.code}: ${r.err}${r.out.slice(0, 300)}`);
      ran++;
    }
    assert.ok(ran >= 5, `${ran} commands ran`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the README commands install into a fresh game and compare releases from that game', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop quick start '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'Workspace', 'My Game');
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'project.godot'), 'config_version=5\n[application]\nconfig/features=PackedStringArray("4.7")\n');
  // Stand in for the sibling clone, validate each path and run the CLI in process.
  cpSync(SKILL, join(cwd, '..', 'unslop-godot', 'skills', 'unslop-godot'), { recursive: true });
  const lines = blocks.filter((b) => b.lang === 'sh').flatMap((b) => b.text.split('\n'));
  const run = async (command) => {
    const line = lines.find((s) => s.startsWith('node ../') && s.includes(' ' + command + ' '));
    assert.ok(line, `missing quick start command: ${command}`);
    const [, script, ...argv] = line.split(/\s+/);
    assert.ok(existsSync(join(cwd, script)), script);
    if (command === 'init') assert.match(line, /--workspace \.($| )/, 'keep paths valid from a game in a larger repository');
    const result = await runCli(argv, { cwd });
    assert.equal(result.code, 0, result.err);
    return result.out;
  };
  await run('init');
  assert.ok(existsSync(join(cwd, 'AGENTS.md')));
  const installed = join(cwd, '.agents', 'skills', 'unslop-godot', 'scripts');
  assert.ok(existsSync(join(installed, 'unslop.mjs')));
  const { packageVersion } = await import(pathToFileURL(join(installed, 'lib', 'cli', 'context.mjs')).href);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(packageVersion(), pkg.version);
  assert.match(await run('upgrade'), /0 new/);
  assert.equal(existsSync(join(cwd, '.unslop', 'state.json')), false);
});

test('the Retry diff in the README is the actual review patch', async () => {
  const shown = blocks.find((b) => b.lang === 'diff' && b.text.includes('RetryButton'));
  assert.ok(shown);
  const args = commands.find((a) => a[0] === 'fix' && a.includes('R005'));
  const preview = await runCli([...args, '--no-color'], { cwd: ROOT });
  assert.equal(preview.code, 0);
  assert.ok(preview.out.includes(shown.text.trim()), preview.out);
});

/** The lines of the first output block that holds `needle`. */
function outputBlock(needle) {
  const block = blocks.find((b) => b.lang === '' && b.text.includes(needle));
  assert.ok(block, `no output block with ${needle}`);
  return block.text.split('\n').filter(Boolean);
}

test('the alias line in the README quotes the path of the script, so a folder with a space in its name still works', () => {
  assert.match(readme, /^alias unslop="node \\"\$PWD\/skills\/unslop-godot\/scripts\/unslop\.mjs\\""$/m);
});

test('the scan line the README shows is a line of the real scan', async () => {
  const real = (await runCli(['scan', 'examples/slop-arena', '--short', '--no-color'], { cwd: ROOT })).out.split('\n');
  const shown = outputBlock('KinematicBody2D');
  assert.equal(shown.length, 1);
  for (const line of shown) assert.ok(real.includes(line), `not in the scan output: ${line}`);
});

test('the head of the scan that the README shows is what the scan prints, from the root of this repository', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-readme-head-'));
  try {
    cpSync(join(ROOT, 'examples', 'slop-arena'), dir, { recursive: true, filter: (src) => !/[\\/]\.(unslop|godot)$/.test(src) });
    const here = process.cwd();
    process.chdir(ROOT);
    const typed = invocation(); // as the person types it: from the root of this repository
    process.chdir(here);
    const text = (await runCli(['scan', dir, '--no-color'], { cwd: ROOT })).out.replaceAll(typed, BARE).replaceAll(dir, 'examples/slop-arena');
    const head = text.slice(0, text.indexOf('\n\n', text.indexOf('To see the safe fixes')));
    assert.match(head, /^Checking against Godot 4\.2 \(from project\.godot\)\.\n\n\d+ findings \(/, 'it is the head with the totals');
    assert.ok(readme.includes(head), `the README's head is not what the scan prints:\n${head}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the init output the README shows is what init says in a project with .claude and .cursor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-readme-init-'));
  try {
    mkdirSync(join(dir, '.claude'));
    mkdirSync(join(dir, '.cursor'));
    writeFileSync(join(dir, 'project.godot'), 'config_version=5\n\n[application]\n\nconfig/name="readme"\nconfig/features=PackedStringArray("4.3")\n');
    const real = (await runCli(['init', '--copy', '--mcp', '--dry-run', '--no-color'], { cwd: dir })).out.split('\n');
    const shown = outputBlock('would create  .unslop.toml');
    assert.equal(shown.length, 8);
    for (const line of shown) assert.ok(real.includes(line), `not in the init output: ${line}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the number of planted mistakes the README gives is the demo\'s', async () => {
  const claimed = Number(/with (\d+) planted mistakes/.exec(readme)?.[1]);
  assert.ok(claimed > 0, 'the README says how many mistakes the demo has');
  const found = JSON.parse((await runCli(['scan', 'examples/slop-arena', '--json'], { cwd: ROOT })).out);
  assert.equal((found.findings ?? found).length, claimed);
});

test('the opening examples match the fixes shown by the two dry runs', async () => {
  const opening = readme.split('## Quick start')[0];
  const examples = [
    ['checkpoint', 'store-review', 'K007', 'scripts/player.gd', 4, 'res://saves', 'user://saves', 'const SAVE_DIR := "user://saves"'],
    ['pause', 'slop-arena', 'L010', 'scripts/pause_menu.gd', 13, 'Inherit', 'When Paused', 'process_mode = Node.PROCESS_MODE_WHEN_PAUSED'],
  ];
  for (const [card, demo, rule, file, line, before, after, change] of examples) {
    const path = `examples/${demo}`;
    const image = `readme/art/${card}.svg`;
    assert.ok(opening.includes(`href="${path}/${file}#L${line}"><img src="${image}"`));
    const drawing = readFileSync(join(ROOT, image), 'utf8');
    for (const label of [before, after]) assert.ok(drawing.includes(`>${label}</text>`));
    const args = ['fix', path, '--only', rule, '--tier', 'review', '--dry-run'];
    assert.ok(opening.includes([BARE, ...args].join(' ')));
    const result = await runCli([...args, '--no-color'], { cwd: ROOT });
    assert.equal(result.code, 0);
    assert.ok(result.out.includes(`${file}: ${rule} line ${line}`));
    assert.ok(result.out.split('\n').some(row => row.startsWith('+') && row.slice(1).trim() === change));
  }
});
