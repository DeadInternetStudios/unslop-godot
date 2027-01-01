// The plugin files for Claude Code and Cursor: manifests, hook commands, slash commands and the
// reviewer agent. A manifest that names a file that is not there, or a hook whose command the tool
// does not understand, fails when someone installs the plugin, which is the worst time to find out.

import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { buildPlugin, outOfDate, PLUGIN_SCRIPT } from '../tools/build-plugin.mjs';
import { projectGodot } from './harness.mjs';
import { CLI, FIXTURES, ROOT, SKILL, lib, runCli } from './helpers.mjs';

const { io } = await lib('cli/io.mjs');
// Node 20 can start registered tests during a top-level await. Finish capturing
// help before the hook tests use the same CLI output streams.
const HELP = (await runCli(['--help'])).out;

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const pkg = json('package.json');

/** `key: value` lines of a front matter block, and the body after it. */
function parse(source) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  assert.ok(m, 'starts with a front matter block');
  const front = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    assert.ok(kv, `a front matter line is key: value, not "${line}"`);
    front[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return { front, body: m[2] };
}

/** A hook command as the host would run it: the plugin folder filled in, split like a shell would. */
function words(command) {
  const filled = command.replaceAll('${CLAUDE_PLUGIN_ROOT}', ROOT);
  return [...filled.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
}

const claudeHooks = json('hooks/hooks.json');
const cursorHooks = json('hooks/cursor-hooks.json');

const commandsOf = (hooks) => Object.values(hooks).flat().flatMap((entry) => (entry.hooks ?? [entry]).map((h) => ({ command: h.command, entry, hook: h })));

// ----- manifests ---------------------------------------------------------------------------------

test('the generated plugin files are what the generator writes', () => {
  assert.deepEqual(outOfDate(), [], 'run: node tools/build-plugin.mjs');
});

test('every manifest names the plugin and carries the package version', () => {
  const claude = json('.claude-plugin/plugin.json');
  const market = json('.claude-plugin/marketplace.json');
  const cursor = json('.cursor-plugin/plugin.json');
  const skill = /^\s*version:\s*"?([\w.-]+)"?/m.exec(read('skills/unslop-godot/SKILL.md'))[1];
  assert.equal(pkg.name, 'unslop-godot');
  for (const [where, v] of [['Claude manifest', claude.version], ['marketplace', market.plugins[0].version], ['Cursor manifest', cursor.version], ['SKILL.md metadata', skill]]) {
    assert.equal(v, pkg.version, `${where} has the package version`);
  }
  for (const name of [claude.name, market.name, market.plugins[0].name, cursor.name]) assert.equal(name, 'unslop-godot');
  assert.equal(market.plugins[0].source, './', 'the marketplace is this repository');
  for (const m of [claude, cursor]) {
    assert.ok(m.description.length > 40 && m.description.length < 400);
    assert.equal(m.license, 'MIT');
  }
});

test('Claude Code loads hooks/hooks.json by itself, and Cursor is pointed at its own file', () => {
  const claude = json('.claude-plugin/plugin.json');
  assert.equal('hooks' in claude, false, 'naming the default hooks file again makes Claude Code report it twice');
  const cursor = json('.cursor-plugin/plugin.json');
  assert.equal(cursor.hooks, './hooks/cursor-hooks.json');
  assert.ok(existsSync(join(ROOT, cursor.hooks)));
  assert.equal(cursorHooks.version, 1, 'Cursor wants a version in its hooks file');
  assert.equal('version' in claudeHooks, false);
  assert.ok(claudeHooks.hooks && !Array.isArray(claudeHooks.hooks));
});

// ----- hooks -------------------------------------------------------------------------------------

test('each hook runs this repository\'s script, with the event and host its file is for', () => {
  const expected = {
    claude: { file: claudeHooks.hooks, events: { SessionStart: 'session-start', PostToolUse: 'post-edit' } },
    cursor: { file: cursorHooks.hooks, events: { sessionStart: 'session-start', postToolUse: 'post-edit' } },
  };
  for (const [host, { file, events }] of Object.entries(expected)) {
    assert.deepEqual(Object.keys(file).sort(), Object.keys(events).sort(), `${host}: only these events are hooked`);
    for (const [event, name] of Object.entries(events)) {
      const found = commandsOf({ [event]: file[event] });
      assert.equal(found.length, 1, `${host} ${event}: one command`);
      const [node, script, ...rest] = words(found[0].command);
      assert.equal(node, 'node');
      assert.equal(resolve(script), CLI, `${host} ${event}: the script path resolves to the one in the skill`);
      assert.ok(existsSync(script));
      assert.deepEqual(rest, ['hook', name, '--host', host]);
      assert.ok(found[0].command.includes(PLUGIN_SCRIPT), 'the path is quoted, because folders have spaces');
      assert.ok(found[0].hook.timeout >= 10 && found[0].hook.timeout <= 30, 'a timeout that a stuck hook cannot outlive');
    }
  }
});

test('the hooks fire for the tools that write files, and for nothing else', () => {
  const claudeMatcher = claudeHooks.hooks.PostToolUse[0].matcher;
  assert.deepEqual(claudeMatcher.split('|').sort(), ['Edit', 'MultiEdit', 'Write']);
  const cursorMatcher = cursorHooks.hooks.postToolUse[0].matcher;
  assert.deepEqual(cursorMatcher.split('|').sort(), ['EditNotebook', 'StrReplace', 'Write']);
  assert.match(claudeHooks.hooks.SessionStart[0].matcher, /^startup\|resume\|clear\|compact$/);
});

/** Run the hook command from a plugin file on a documented payload, the way the host would. */
async function hookAnswer(file, event, fixture, project, state) {
  const found = commandsOf({ [event]: file[event] })[0];
  const body = readFileSync(join(FIXTURES, 'hooks', fixture), 'utf8').replaceAll('${PROJECT}', () => JSON.stringify(project).slice(1, -1));
  const saved = io.in;
  const keep = { claude: process.env.CLAUDE_PLUGIN_DATA, cursor: process.env.CURSOR_PLUGIN_DATA };
  io.in = async () => body;
  process.env.CLAUDE_PLUGIN_DATA = state;
  process.env.CURSOR_PLUGIN_DATA = state;
  try {
    return await runCli(words(found.command).slice(2), { cwd: tmpdir() });
  } finally {
    io.in = saved;
    for (const [name, v] of [['CLAUDE_PLUGIN_DATA', keep.claude], ['CURSOR_PLUGIN_DATA', keep.cursor]]) {
      if (v === undefined) delete process.env[name];
      else process.env[name] = v;
    }
  }
}

function lab() {
  const root = mkdtempSync(join(tmpdir(), 'unslop-plugin-'));
  const state = mkdtempSync(join(tmpdir(), 'unslop-plugin-state-'));
  writeFileSync(join(root, 'project.godot'), projectGodot('4.2'));
  writeFileSync(join(root, 'player.gd'), 'extends KinematicBody2D\n\nvar speed = 200\n\nfunc _physics_process(delta):\n\tvar v = Vector2(speed, 0)\n\tv = move_and_slide(v)\n');
  return { root, state, cleanup: () => { rmSync(root, { recursive: true, force: true }); rmSync(state, { recursive: true, force: true }); } };
}

test('Claude Code: the hook command from hooks/hooks.json answers the documented payloads', async () => {
  const t = lab();
  try {
    const start = await hookAnswer(claudeHooks.hooks, 'SessionStart', 'claude-session-start.json', t.root, t.state);
    assert.equal(start.code, 0);
    assert.match(start.out, /^\[unslop-godot\] Godot project "fixture": target 4\.2/);
    const edit = await hookAnswer(claudeHooks.hooks, 'PostToolUse', 'claude-post-tool-use.json', t.root, t.state);
    assert.equal(edit.code, 2, 'exit code 2 sends standard error to the model');
    assert.match(edit.err, /^unslop-godot: 2 problems in player\.gd \(target Godot 4\.2\)/);
    assert.equal(edit.out, '');
  } finally {
    t.cleanup();
  }
});

test('Cursor: the hook command from hooks/cursor-hooks.json answers the documented payloads', async () => {
  const t = lab();
  try {
    const start = await hookAnswer(cursorHooks.hooks, 'sessionStart', 'cursor-session-start.json', t.root, t.state);
    assert.equal(start.code, 0);
    assert.match(JSON.parse(start.out).additional_context, /^\[unslop-godot\] Godot project "fixture": target 4\.2/);
    const edit = await hookAnswer(cursorHooks.hooks, 'postToolUse', 'cursor-post-tool-use.json', t.root, t.state);
    assert.equal(edit.code, 0);
    assert.match(JSON.parse(edit.out).additional_context, /^unslop-godot: 2 problems in player\.gd/);
  } finally {
    t.cleanup();
  }
});

test('the payload fixtures say that they were documented, not recorded', () => {
  const readme = readFileSync(join(FIXTURES, 'hooks', 'README.md'), 'utf8');
  assert.match(readme, /\*\*Status: documented, not recorded\.\*\*/);
  const files = readdirSync(join(FIXTURES, 'hooks')).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(files, ['claude-post-tool-use.json', 'claude-session-start.json', 'cursor-post-tool-use.json', 'cursor-session-start.json']);
  for (const f of files) assert.doesNotThrow(() => JSON.parse(readFileSync(join(FIXTURES, 'hooks', f), 'utf8').replaceAll('${PROJECT}', '/p')), f);
});

// ----- commands and the agent --------------------------------------------------------------------

const CLI_COMMANDS = new Set([...HELP.matchAll(/^ {2}([a-z]+)\b/gm)].map((m) => m[1]));
const HELP_FLAGS = new Set([...HELP.matchAll(/--[a-z-]+/g)].map((m) => m[0]));

/** Every command a markdown file tells the model to run: the code spans that start with a tool command. */
function toolCalls(body) {
  return [...body.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim()).filter((span) => CLI_COMMANDS.has(span.split(/\s+/)[0]));
}

const COMMAND_FILES = readdirSync(join(ROOT, 'commands')).filter((f) => f.endsWith('.md')).sort();

test('the plugin includes a command for each advertised workflow', () => {
  assert.deepEqual(COMMAND_FILES, ['check.md', 'explain.md', 'facts.md', 'fix.md', 'playtest.md', 'probe.md', 'strict.md', 'upgrade.md']);
});

for (const file of COMMAND_FILES) {
  test(`commands/${file}: front matter, the skill by name, and only commands and flags the tool has`, () => {
    const { front, body } = parse(read(`commands/${file}`));
    assert.ok(front.description.length > 20 && front.description.length <= 140, 'a description that fits a menu line');
    assert.ok(front['argument-hint'], 'says what to type after the command');
    assert.match(body, /unslop-godot skill/, 'sends the model to the skill, which says how to run the tool');
    assert.match(body, /\$ARGUMENTS/);
    const calls = toolCalls(body);
    assert.ok(calls.length >= 1, 'names at least one tool command');
    for (const call of calls) {
      for (const flag of call.match(/--[a-z-]+/g) ?? []) assert.ok(HELP_FLAGS.has(flag), `${call}: --help lists ${flag}`);
    }
    assert.ok(body.split(/\s+/).length < 200, 'short enough to read in a glance');
  });
}

test('the read-only commands say so, and the fix command does not forbid editing', () => {
  for (const f of ['check.md', 'strict.md', 'explain.md', 'playtest.md', 'upgrade.md']) assert.match(parse(read(`commands/${f}`)).body, /Change nothing|Do not edit any file|Do not apply a fix/);
  assert.doesNotMatch(parse(read('commands/fix.md')).body, /Change nothing|Do not edit/);
});

test('the reviewer agent cannot edit, and tells the model so', () => {
  const { front, body } = parse(read('agents/godot-slop-reviewer.md'));
  assert.equal(front.name, 'godot-slop-reviewer');
  const tools = front.tools.split(',').map((t) => t.trim());
  assert.deepEqual(tools.sort(), ['Bash', 'Glob', 'Grep', 'Read']);
  assert.match(front.description, /does not edit files/);
  assert.match(body, /you must not fix it/);
  assert.equal(front.model, 'inherit');
  for (const call of toolCalls(body)) {
    for (const flag of call.match(/--[a-z-]+/g) ?? []) assert.ok(HELP_FLAGS.has(flag), `${call}: --help lists ${flag}`);
  }
  assert.ok(toolCalls(body).some((c) => c.startsWith('scan --changed')), 'it scans what changed');
  for (const ref of body.match(/references\/[\w-]+\.md/g) ?? []) assert.ok(existsSync(join(SKILL, ref)), `${ref} exists in the skill`);
});

test('the commands send the model only to references that exist', () => {
  for (const f of COMMAND_FILES) {
    for (const ref of read(`commands/${f}`).match(/references\/[\w-]+\.md/g) ?? []) assert.ok(existsSync(join(SKILL, ref)), `${f}: ${ref}`);
  }
});

// ----- the repository as a skill folder ---------------------------------------------------------

test('the skill is reachable from the folders agents look in, and the plugin ships no copy of it', () => {
  for (const link of ['.agents/skills/unslop-godot', '.claude/skills/unslop-godot']) {
    const at = join(ROOT, link);
    assert.ok(lstatSync(at).isSymbolicLink(), `${link} is a link, so there is one copy of the skill`);
    assert.equal(realpathSync(at), realpathSync(SKILL));
    assert.ok(existsSync(join(at, 'SKILL.md')));
  }
  assert.deepEqual(Object.keys(buildPlugin(pkg.version)).filter((p) => p.startsWith('skills/')), []);
});

// ----- this workspace's own MCP configuration ----------------------------------------------------

test('the MCP configs in this repository start this repository\'s server, for Cursor and for Claude Code', async () => {
  const { mcpEntry, SERVER_NAME } = await lib('init/agent-files.mjs');
  const cursor = json('.cursor/mcp.json').mcpServers[SERVER_NAME];
  const claude = json('.mcp.json').mcpServers[SERVER_NAME];
  const script = 'skills/unslop-godot/scripts/unslop.mjs';
  assert.deepEqual(claude, mcpEntry(script), 'what init --mcp writes for a project that holds the skill');
  assert.deepEqual(cursor, mcpEntry(`\${workspaceFolder}/${script}`));
  assert.ok(existsSync(join(ROOT, script)), 'the path is a file that is there');
  assert.equal(join(ROOT, script), CLI);
});
