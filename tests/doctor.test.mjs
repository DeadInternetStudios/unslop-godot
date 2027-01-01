// `doctor`: what is ready on this machine and what is wired into this project. It reads, it never
// changes anything, and a problem is shown in plain words.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { git } from '../tools/lib/engine-source.mjs';
import { projectGodot } from './harness.mjs';
import { fakeGodot, lib, runCli } from './helpers.mjs';

const posix = process.platform !== 'win32';
const { wiredHosts, agentFiles, doctorChecks } = await lib('cli/commands/doctor.mjs');

function project(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-doctor-'));
  writeFileSync(join(root, 'project.godot'), projectGodot('4.2'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const tree = (root) => {
  const out = {};
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out[p.slice(root.length)] = readFileSync(p, 'utf8');
    }
  };
  walk(root);
  return out;
};

const named = (doc) => Object.fromEntries(doc.checks.map((c) => [c.name, c]));
const missingEngine = () => join(tmpdir(), 'unslop-no-such-godot');

test('wiredHosts reads the agent settings of a project and names who runs our hooks', () => {
  const none = project({ '.claude/settings.json': '{"permissions":{}}', '.cursor/hooks.json': '{"version":1,"hooks":{}}' });
  const claude = project({ '.claude/settings.local.json': '{"hooks":{"PostToolUse":[{"hooks":[{"command":"node /x/unslop.mjs hook post-edit"}]}]}}' });
  const both = project({ '.claude/settings.json': 'node unslop.mjs', '.cursor/hooks.json': '{"hooks":{"postToolUse":[{"command":"node unslop.mjs hook post-edit"}]}}' });
  try {
    assert.deepEqual(wiredHosts(none.root), []);
    assert.deepEqual(wiredHosts(claude.root), ['Claude Code']);
    assert.deepEqual(wiredHosts(both.root), ['Claude Code', 'Cursor']);
    assert.deepEqual(wiredHosts(join(tmpdir(), 'unslop-nowhere-at-all')), []);
  } finally {
    none.cleanup();
    claude.cleanup();
    both.cleanup();
  }
});

test('in a project it checks node, the tool, the facts, the probe and playtest scripts, the project, its settings, git, the hooks and the engine', { skip: !posix }, async () => {
  const t = project({ 'player.gd': 'extends Node\n', 'level.tscn': '[gd_scene format=3]\n\n[node name="L" type="Node"]\n', '.claude/settings.json': '{"hooks":"unslop"}' });
  const bin = mkdtempSync(join(tmpdir(), 'unslop-doctor-bin-'));
  try {
    const godot = fakeGodot(bin, { version: '4.2.2.stable.official.abc123' });
    const before = tree(t.root);
    const r = await runCli(['doctor', t.root, '--json', '--binary', godot]);
    assert.equal(r.code, 0, r.out);
    const doc = JSON.parse(r.out);
    assert.equal(doc.tool, 'unslop-godot');
    assert.match(doc.version, /^\d+\.\d+\.\d+/);
    assert.equal(doc.ok, true);
    assert.deepEqual(doc.checks.map((c) => c.name).filter((n) => n !== 'engine cache'), ['node', 'tool', 'facts', 'probe script', 'playtest script', 'starter', 'project', 'config', 'git', 'agent hooks', 'agent files', 'engine']); // the engine cache is listed when the machine has one
    const by = named(doc);
    assert.equal(by.node.status, 'ok');
    assert.match(by.tool.detail, /^unslop-godot \d+\.\d+\.\d+, run as: /);
    assert.match(by.facts.detail, /^Godot 4\.0 to 4\.\d+(\.\d+)?, \d+ versions, built by /);
    assert.equal(by['probe script'].status, 'ok');
    assert.equal(by['playtest script'].status, 'ok');
    assert.equal(by.starter.status, 'ok');
    assert.match(by.project.detail, /^fixture at .*unslop-doctor-.*: target Godot 4\.2, 1 script, 1 scene$/);
    assert.equal(by.config.detail, 'no .unslop.toml (the defaults apply)');
    assert.equal(by['agent hooks'].detail, 'Claude Code run unslop-godot hooks in this project');
    assert.equal(by.engine.status, 'ok');
    assert.match(by.engine.detail, /^1 binary: 4\.2\.2\./);
    assert.deepEqual(tree(t.root), before, 'doctor writes nothing');
  } finally {
    rmSync(bin, { recursive: true, force: true });
    t.cleanup();
  }
});

test('the text lists a status, a name and what it found, then says whether the tool is ready', { skip: !posix }, async () => {
  const t = project();
  try {
    const r = await runCli(['doctor', t.root, '--no-color', '--binary', missingEngine()]);
    assert.equal(r.code, 0, 'a missing engine is a warning: scan, fix and lookup work without one');
    const lines = r.out.trimEnd().split('\n');
    assert.match(lines[0], /^ok {4}node {2,}v\d+\./);
    assert.match(r.out, /^ok {4}probe script {2,}bundled, so probe can play a scene$/m);
    assert.match(r.out, /^ok {4}playtest script {2}bundled, so playtest can inspect and play a scene$/m);
    assert.match(r.out, /^info {2}git {2,}not in a git repository, or git is not installed: fix makes a backup first; scan --changed is not available$/m);
    assert.match(r.out, /^info {2}agent hooks {2,}no agent hook in this project \(init sets one up\)$/m);
    assert.match(r.out, /^warn {2}engine {2,}no Godot binary found, so check, probe and playtest cannot run\./m);
    assert.ok(r.out.includes(`The path you named, ${missingEngine()}, is not a file.`), r.out);
    assert.equal(lines.at(-1), 'Ready. Some things are not set up; they are listed above.');
    assert.ok(!/\u001b\[/.test(r.out), 'no colour with --no-color');
    const noColor = process.env.NO_COLOR;
    delete process.env.NO_COLOR; // a machine that sets it would hide the colour this asks for
    try {
      const colour = await runCli(['doctor', t.root, '--color', '--binary', missingEngine()]);
      assert.match(colour.out, /\u001b\[32mok {2}\u001b\[0m/);
      assert.match(colour.out, /\u001b\[33mwarn\u001b\[0m/);
    } finally {
      if (noColor !== undefined) process.env.NO_COLOR = noColor;
    }
  } finally {
    t.cleanup();
  }
});

test('a settings file that does not parse is a failure the doctor names, and the exit code says so', { skip: !posix }, async () => {
  const t = project({ '.unslop.toml': 'ignore = [oops\n' });
  try {
    const r = await runCli(['doctor', t.root, '--no-color', '--binary', missingEngine()]);
    assert.equal(r.code, 1);
    assert.match(r.out, /^fail {2}config {2,}/m);
    assert.match(r.out, /^info {2}project {2,}.*not read until the settings file is fixed$/m);
    assert.match(r.out, /\.unslop\.toml/);
    assert.equal(r.out.trimEnd().split('\n').at(-1), '1 problem to fix before the tool works as it should.');
    const json = JSON.parse((await runCli(['doctor', t.root, '--json', '--binary', missingEngine()])).out);
    assert.equal(json.ok, false);
  } finally {
    t.cleanup();
  }
});

test('outside a project it says so and still checks the tool and the machine', { skip: !posix }, async () => {
  const nowhere = mkdtempSync(join(tmpdir(), 'unslop-doctor-nowhere-'));
  try {
    const r = await runCli(['doctor', '--json', '--binary', missingEngine()], { cwd: nowhere });
    assert.equal(r.code, 0);
    const by = named(JSON.parse(r.out));
    assert.equal(by.project.status, 'info');
    assert.match(by.project.detail, /^no project\.godot at or above here\./);
    assert.ok(!('config' in by) && !('git' in by) && !('agent hooks' in by), 'the project checks are left out');
    assert.equal(by.node.status, 'ok');
    assert.equal(by.facts.status, 'ok');
  } finally {
    rmSync(nowhere, { recursive: true, force: true });
  }
});

test('in a git repository it says whether a fix could be undone', { skip: !posix }, async () => {
  const t = project({ 'a.gd': 'extends Node\n' });
  try {
    git(t.root, ['init', '-q']);
    git(t.root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'add', '-A']);
    git(t.root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start']);
    const clean = named(JSON.parse((await runCli(['doctor', t.root, '--json', '--binary', missingEngine()])).out));
    assert.equal(clean.git.status, 'ok');
    assert.equal(clean.git.detail, 'the project is in a git repository, clean: fix can write and git is the undo');
    writeFileSync(join(t.root, 'a.gd'), 'extends Node2D\n');
    writeFileSync(join(t.root, 'b.gd'), 'extends Node\n');
    const dirty = named(JSON.parse((await runCli(['doctor', t.root, '--json', '--binary', missingEngine()])).out));
    assert.match(dirty.git.detail, /^the project is in a git repository with 2 changed files, so fix asks for a backup first$/);
  } finally {
    t.cleanup();
  }
});

test('help lists the commands that set up and check the agent side', async () => {
  const help = (await runCli(['--help'])).out;
  for (const command of ['init [path]', 'hook <event>', 'mcp ', 'doctor [path]']) assert.ok(help.includes(`  ${command}`), command);
});

test('node 20 is enough and node 19 is not, and the message says which version is needed', () => {
  const at = (node) => named({ checks: doctorChecks({ _: [], opts: { binary: missingEngine() } }, tmpdir(), { node }) }).node;
  for (const fine of ['20.0.0', '20.19.1', '22.3.0', '24.1.0']) {
    assert.equal(at(fine).status, 'ok', fine);
    assert.equal(at(fine).detail, `v${fine}`);
  }
  for (const old of ['19.9.9', '18.20.4', '16.0.0']) {
    assert.equal(at(old).status, 'fail', old);
    assert.equal(at(old).detail, `v${old}. Version 20 or later is needed.`);
  }
});

test('a machine with everything in place is told it is ready, with no list of things left to do', { skip: !posix }, async () => {
  const t = project({ 'player.gd': 'extends Node\n' });
  const bin = mkdtempSync(join(tmpdir(), 'unslop-doctor-bin-'));
  try {
    const r = await runCli(['doctor', t.root, '--no-color', '--binary', fakeGodot(bin, { version: '4.2.2.stable.official.abc123' })]);
    assert.equal(r.code, 0);
    assert.ok(!/^warn /m.test(r.out) && !/^fail /m.test(r.out));
    assert.equal(r.out.trimEnd().split('\n').at(-1), 'Ready.');
  } finally {
    rmSync(bin, { recursive: true, force: true });
    t.cleanup();
  }
});

test('the engine cache is listed when there is one: names in order, hidden entries left out, "empty" when it holds nothing', { skip: !posix }, async () => {
  const t = project();
  const home = mkdtempSync(join(tmpdir(), 'unslop-doctor-home-'));
  const kept = process.env.HOME;
  process.env.HOME = home;
  const run = async () => named(JSON.parse((await runCli(['doctor', t.root, '--json', '--binary', missingEngine()])).out))['engine cache'];
  try {
    assert.equal(await run(), undefined, 'no cache folder, no line');
    const cache = join(home, '.cache', 'unslop-godot', 'godot');
    mkdirSync(cache, { recursive: true });
    assert.deepEqual(await run(), { name: 'engine cache', status: 'info', detail: `${cache}: empty` });
    for (const d of ['4.6.3', '4.2.2', '.partial']) mkdirSync(join(cache, d));
    assert.equal((await run()).detail, `${cache}: 4.2.2, 4.6.3`);
  } finally {
    if (kept === undefined) delete process.env.HOME;
    else process.env.HOME = kept;
    rmSync(home, { recursive: true, force: true });
    t.cleanup();
  }
});

test('agentFiles names the rule, the block and the MCP entries that mention this tool, and only those', () => {
  const none = project({ '.cursor/rules/other.mdc': 'x', 'AGENTS.md': '# mine\n', '.mcp.json': '{"mcpServers":{"github":{}}}', '.codex/config.toml': '[mcp_servers.github]\n' });
  const all = project({
    '.cursor/rules/unslop-godot.mdc': '---\n---\n',
    'AGENTS.md': '# mine\n\n<!-- unslop-godot:start -->\nx\n<!-- unslop-godot:end -->\n',
    '.mcp.json': '{"mcpServers":{"unslop-godot":{"command":"node"}}}',
    '.cursor/mcp.json': '{"mcpServers":{"unslop-godot":{"command":"node"}}}',
    '.codex/config.toml': '[mcp_servers.unslop-godot]\ncommand = "node"\n',
  });
  const quoted = project({ '.codex/config.toml': '[mcp_servers."unslop-godot"]\ncommand = "node"\n' });
  const longer = project({ '.codex/config.toml': '[mcp_servers.unslop-godot-extra]\n' });
  try {
    assert.deepEqual(agentFiles(none.root), []);
    assert.deepEqual(agentFiles(all.root), ['a Cursor rule', 'a block in AGENTS.md', 'the MCP server for Claude Code and Cursor and Codex']);
    assert.deepEqual(agentFiles(quoted.root), ['the MCP server for Codex']);
    assert.deepEqual(agentFiles(longer.root), [], 'another server whose name starts the same is not ours');
    assert.deepEqual(agentFiles(join(tmpdir(), 'unslop-nowhere-at-all')), []);
  } finally {
    for (const t of [none, all, quoted, longer]) t.cleanup();
  }
});

test('doctor looks for the agent files where init put them: in the git repository above the project', { skip: !posix }, async () => {
  const repo = mkdtempSync(join(tmpdir(), 'unslop-doctor-repo-'));
  try {
    mkdirSync(join(repo, 'game'));
    writeFileSync(join(repo, 'game', 'project.godot'), projectGodot('4.2'));
    git(repo, ['init', '-q']);
    const run = async () => named(JSON.parse((await runCli(['doctor', join(repo, 'game'), '--json', '--binary', missingEngine()])).out));
    const bare = await run();
    assert.equal(bare['agent hooks'].detail, 'no agent hook in this project (init sets one up)');
    assert.match(bare['agent files'].detail, /^none \(init writes /);
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, '.claude', 'settings.json'), '{"hooks":{"PostToolUse":[{"hooks":[{"command":"node /x/unslop.mjs hook post-edit"}]}]}}');
    writeFileSync(join(repo, 'AGENTS.md'), '<!-- unslop-godot:start -->\n<!-- unslop-godot:end -->\n');
    const wired = await run();
    assert.equal(wired['agent hooks'].detail, 'Claude Code run unslop-godot hooks in this project');
    assert.equal(wired['agent files'].detail, 'a block in AGENTS.md');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
