// A flag the tool does not know is refused, with the nearest one named. Before, `scan --jsonn`
// ran a plain scan and said nothing, so a model that mistyped `--fail-on` or `--min-confidence`
// got a different run than it asked for and could not tell. The other half: every option the
// help lists for a command is one that command takes.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { lib, runCli } from './helpers.mjs';

for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key]; // this file runs in its own process: no engine is looked for

const dir = mkdtempSync(join(tmpdir(), 'unslop-options-'));
after(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, 'project.godot'), 'config_version=5\n\n[application]\nconfig/features=PackedStringArray("4.3")\n');
writeFileSync(join(dir, 'player.gd'), 'extends Node2D\n\nfunc _ready():\n\tpass\n');

/** What the command line would print for an Error: the message, and exit code 2. */
async function run(argv) {
  try {
    const r = await runCli(argv, { cwd: dir });
    return { message: r.err, code: r.code };
  } catch (e) {
    return { message: String(e.message), code: 2 };
  }
}

const TAKE_AN_OPTION = ['scan', 'fix', 'check', 'probe', 'report', 'init', 'backup', 'restore', 'lookup', 'explain', 'facts', 'version', 'doctor', 'rules', 'mcp'];

test('every command refuses an option it does not know', async () => {
  for (const command of TAKE_AN_OPTION) {
    const target = command === 'lookup' ? [command, 'Node'] : command === 'explain' ? [command, 'V010'] : [command];
    const r = await run([...target, '--no-such-thing']);
    assert.match(r.message, /unknown option --no-such-thing/, `${command}: ${r.message}`);
    assert.equal(r.code, 2, command);
  }
});

test('the refusal names the option that is a letter or two away', async () => {
  for (const [command, typo, meant] of [
    ['scan', '--jsonn', '--json'],
    ['scan', '--fail-no', '--fail-on'],
    ['scan', '--min-confidense', '--min-confidence'],
    ['scan', '--shrot', '--short'],
    ['fix', '--dry-runn', '--dry-run'],
    ['fix', '--tiers', '--tier'],
    ['check', '--stict', '--strict'],
    ['probe', '--second', '--seconds'],
    ['backup', '--projct', '--project'],
  ]) {
    const r = await run([command, typo]);
    assert.match(r.message, new RegExp(`unknown option ${typo}\\. Did you mean ${meant}\\?`), `${command} ${typo}: ${r.message}`);
  }
  const far = await run(['scan', '--something-else']);
  assert.doesNotMatch(far.message, /Did you mean/, 'a guess that is nowhere near is not offered');
});

test('a name for the Godot version that is not an option is answered with --godot', async () => {
  for (const [command, typo] of [['lookup', '--version'], ['scan', '--godot-version'], ['check', '--target'], ['scan', '--engine'], ['lookup', '--target-version']]) {
    const r = await run([command, ...(command === 'lookup' ? ['Node.queue_free'] : []), typo, '4.2']);
    assert.match(r.message, new RegExp(`^unknown option ${typo}\\. Did you mean --godot\\? It sets the Godot version to answer for`), `${command} ${typo}: ${r.message}`);
    assert.equal(r.code, 2);
  }
  const no = await run(['backup', '--version', '4.2']);
  assert.doesNotMatch(no.message, /--godot/, 'a command that has no --godot does not point at it');
});

test('the refusal holds for --option=value and for an option left at the end', async () => {
  assert.match((await run(['scan', '--jsonn=1'])).message, /unknown option --jsonn\. Did you mean --json\?/);
  assert.match((await run(['fix', '--dry-run', '--tir'])).message, /unknown option --tir\. Did you mean --tier\?/);
  assert.match((await run(['scan', '--onlyy', 'V010'])).message, /unknown option --onlyy\. Did you mean --only\?/);
});

/** Option → what to give it. */
const VALUES = {
  godot: '4.3', only: 'V010', skip: 'D001', tier: 'review', files: 'player.gd', min_confidence: 'high', fail_on: 'never',
  binary: '/nonexistent/godot', timeout: '5', scene: 'res://main.tscn', seconds: '1', fps: '30,60', ticks: '30,60',
  actions: 'ui_right:0-1', track: 'Player', width: '100', raw: join(dir, 'raw'), workspace: dir, host: 'claude', project: dir,
  limit: '5', status: 'planned', family: 'V', log: join(dir, 'saved.log'),
};
writeFileSync(VALUES.log, 'ERROR: something Godot printed\n');

const NEEDS_AN_ENGINE = new Set(['check', 'probe', 'version', 'doctor']);
const NEVER_RUN = new Set(['hook']); // it reads the host's JSON on standard input

/** The (command, option) pairs the help promises, for every row but the two that every command takes. */
async function documented() {
  const { optionRows } = await lib('cli/help.mjs');
  const { EVERYWHERE } = await lib('cli/args.mjs');
  const { optionsOf, SPECS } = await lib('cli/specs.mjs');
  const everywhere = new Set(EVERYWHERE.map((k) => `--${k.replace(/_/g, '-')}`));
  const pairs = [];
  for (const row of optionRows()) {
    for (const option of row.options.filter((o) => !everywhere.has(o))) {
      const commands = row.commands ?? Object.keys(SPECS).filter((c) => optionsOf(c).includes(option));
      for (const command of commands) pairs.push({ command, option });
    }
  }
  return pairs;
}

test('the help lists options, and for most commands', async () => {
  const pairs = await documented();
  assert.ok(pairs.length >= 80, `${pairs.length} options found in the help`);
  const commands = new Set(pairs.map((p) => p.command));
  for (const c of ['scan', 'fix', 'check', 'probe', 'report', 'init', 'mcp', 'rules', 'explain', 'lookup', 'facts', 'version', 'doctor', 'backup', 'restore', 'hook']) assert.ok(commands.has(c), `${c} has an option in the help`);
});

test('every option the help lists for a command is one that command takes', async () => {
  const failures = [];
  for (const { command, option } of await documented()) {
    if (NEVER_RUN.has(command)) continue;
    const key = option.slice(2).replace(/-/g, '_');
    const argv = [command, option, ...(key in VALUES ? [VALUES[key]] : [])];
    if (command === 'fix' || command === 'init') argv.push('--dry-run');
    if (command === 'mcp' && option !== '--list') continue; // a server would wait for input
    if (command === 'lookup') argv.splice(1, 0, 'Node');
    if (command === 'explain' && key !== 'log') argv.splice(1, 0, 'V010');
    if (NEEDS_AN_ENGINE.has(command) && key !== 'binary') argv.push('--binary', '/nonexistent/godot'); // never the Godot that is on this machine
    const r = await run(argv);
    if (/unknown option/.test(r.message)) failures.push(`${command} ${option}: ${r.message.trim()}`);
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('--no-color and --color are taken by every command', async () => {
  const { parseArgs } = await lib('cli/args.mjs');
  const { SPECS } = await lib('cli/specs.mjs');
  for (const command of Object.keys(SPECS)) {
    const args = parseArgs(['--no-color', '--color'], SPECS[command]);
    assert.deepEqual([args.opts.no_color, args.opts.color], [true, true], command);
  }
});
