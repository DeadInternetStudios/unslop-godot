// What `init` writes for each agent besides the hooks: a Cursor rule, a block in AGENTS.md for
// Codex, and with --mcp the entry that starts the server. Nothing somebody wrote may be lost, and
// a second run finds nothing to do.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { lib, runCli } from './helpers.mjs';

const files = await lib('init/agent-files.mjs');
const { initProject } = await lib('init/init.mjs');
const { BLOCK_START, BLOCK_END, SERVER_NAME } = files;

const SCRIPT = '/opt/tools/unslop-godot/scripts/unslop.mjs';

function workspace({ dirs = [], files: extra = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-agents-'));
  writeFileSync(join(root, 'project.godot'), projectGodot('4.2'));
  for (const d of dirs) mkdirSync(join(root, d), { recursive: true });
  for (const [rel, body] of Object.entries(extra)) {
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
      else if (!e.isSymbolicLink()) out[p.slice(root.length).split(sep).join('/')] = readFileSync(p, 'utf8');
    }
  };
  walk(root);
  return out;
};
const summary = (actions) => Object.fromEntries(actions.map((a) => [a.path, a.action]));
const read = (root, rel) => readFileSync(join(root, rel), 'utf8');

// ----- the text of the rule and the block --------------------------------------------------------

test('the Cursor rule is read only when a Godot file is in play, and names the three things to run', () => {
  const rule = files.cursorRule('node "/x/unslop.mjs"', { skillPath: '.agents/skills/unslop-godot/SKILL.md' });
  const [open, ...rest] = rule.split('\n');
  assert.equal(open, '---');
  const front = rest.slice(0, rest.indexOf('---'));
  assert.deepEqual(front.map((l) => l.split(':')[0]), ['description', 'globs', 'alwaysApply']);
  assert.ok(front.includes('alwaysApply: false'));
  assert.ok(front.includes('globs: "**/*.gd,**/*.tscn,**/*.tres,**/*.gdshader"'));
  assert.match(rule, /repairs Godot code that an AI wrote\. It does not write new features\./);
  assert.match(rule, /`node "\/x\/unslop\.mjs" lookup <Class\.member>`/);
  assert.match(rule, /`node "\/x\/unslop\.mjs" scan --changed`/);
  assert.match(rule, /`node "\/x\/unslop\.mjs" check`.*`node "\/x\/unslop\.mjs" report`/);
  assert.match(rule, /`\.agents\/skills\/unslop-godot\/SKILL\.md`/);
  assert.ok(!files.cursorRule('node x', {}).includes('SKILL.md'), 'no path to a skill that is not in the project');
  assert.ok(rule.endsWith('\n'));
});

test('every command the rule and the block show is one the tool has', async () => {
  const help = (await runCli(['--help'])).out;
  for (const text of [files.cursorRule('node x', {}), files.agentsBlock('node x', {})]) {
    for (const [, word, flags] of text.matchAll(/`node x (\w+)([^`]*)`/g)) {
      assert.ok(new RegExp(`^ {2}${word}\\b`, 'm').test(help), `${word} is a command`);
      for (const flag of flags.match(/--[a-z-]+/g) ?? []) assert.ok(help.includes(flag), `${word} ${flag}`);
    }
  }
});

// ----- AGENTS.md ---------------------------------------------------------------------------------

test('a block is added after what is there, with a blank line between, and never changes the text before it', () => {
  const block = files.agentsBlock('node x', {});
  assert.deepEqual(files.mergeBlock(null, block), { text: block, changed: true });
  assert.deepEqual(files.mergeBlock('', block), { text: block, changed: true });
  for (const [before, gap] of [['# Rules\nBe kind.\n', '\n'], ['# Rules\nBe kind.', '\n\n'], ['# Rules\n\n', ''], ['# Rules\n\n\n', '']]) {
    const merged = files.mergeBlock(before, block);
    assert.equal(merged.changed, true);
    assert.equal(merged.text, `${before}${gap}${block}`);
    assert.ok(merged.text.startsWith(before), 'the user\'s text is a prefix of the result');
  }
});

test('a block that is there is found, even one a person edited, and left exactly as it is', () => {
  const edited = `# Mine\n\n${BLOCK_START}\nI changed this.\n${BLOCK_END}\n\nMore of mine.\n`;
  assert.deepEqual(files.mergeBlock(edited, files.agentsBlock('node x', {})), { text: edited, changed: false });
});

test('Codex: AGENTS.md is made when asked for, extended when it is there, and found again by the second run', () => {
  const t = workspace();
  try {
    const first = initProject({ root: t.root }, { script: SCRIPT, codex: true });
    assert.deepEqual(summary(first), { '.unslop.toml': 'created', 'AGENTS.md': 'created' });
    const text = read(t.root, 'AGENTS.md');
    assert.ok(text.startsWith(BLOCK_START) && text.endsWith(`${BLOCK_END}\n`));
    assert.match(text, /node "\/opt\/tools\/unslop-godot\/scripts\/unslop\.mjs" scan --changed/);
    const before = tree(t.root);
    assert.deepEqual(summary(initProject({ root: t.root }, { script: SCRIPT })), { '.unslop.toml': 'unchanged', 'AGENTS.md': 'unchanged' }, 'the file is there now, so Codex is found without the flag');
    assert.deepEqual(tree(t.root), before);
  } finally {
    t.cleanup();
  }
});

test('Codex: an AGENTS.md that is there gets the block at the end and keeps every byte before it', () => {
  const mine = '# Project rules\n\n- Use tabs.\n- Never touch addons/.\n';
  const t = workspace({ files: { 'AGENTS.md': mine } });
  try {
    const actions = initProject({ root: t.root }, { script: SCRIPT });
    const agents = actions.find((a) => a.path === 'AGENTS.md');
    assert.equal(agents.action, 'updated');
    assert.match(agents.note, /a block was added at the end; the rest of the file was not touched/);
    assert.ok(read(t.root, 'AGENTS.md').startsWith(`${mine}\n${BLOCK_START}`));
    const dry = workspace({ files: { 'AGENTS.md': mine } });
    try {
      const would = initProject({ root: dry.root }, { script: SCRIPT, dryRun: true });
      assert.equal(summary(would)['AGENTS.md'], 'would update');
      assert.equal(read(dry.root, 'AGENTS.md'), mine);
    } finally {
      dry.cleanup();
    }
  } finally {
    t.cleanup();
  }
});

test('an AGENTS.md that cannot be read is reported and left alone', () => {
  const t = workspace({ dirs: ['AGENTS.md'] });
  try {
    const actions = initProject({ root: t.root }, { script: SCRIPT });
    const agents = actions.find((a) => a.path === 'AGENTS.md');
    assert.equal(agents.action, 'skipped');
    assert.match(agents.note, /^it cannot be read \(EISDIR\), so it was not touched$/);
  } finally {
    t.cleanup();
  }
});

// ----- the Cursor rule ---------------------------------------------------------------------------

test('Cursor: the rule is made once, and a rule of the same name is the user\'s and stays', () => {
  const t = workspace({ dirs: ['.cursor'] });
  try {
    const first = initProject({ root: t.root }, { script: SCRIPT });
    assert.equal(summary(first)['.cursor/rules/unslop-godot.mdc'], 'created');
    const rule = read(t.root, '.cursor/rules/unslop-godot.mdc');
    assert.match(rule, /^---\ndescription: /);
    writeFileSync(join(t.root, '.cursor/rules/unslop-godot.mdc'), '---\nalwaysApply: true\n---\nmy own words\n');
    const again = initProject({ root: t.root }, { script: SCRIPT });
    const kept = again.find((a) => a.path === '.cursor/rules/unslop-godot.mdc');
    assert.equal(kept.action, 'unchanged');
    assert.equal(kept.note, 'already there; it was left alone');
    assert.equal(read(t.root, '.cursor/rules/unslop-godot.mdc'), '---\nalwaysApply: true\n---\nmy own words\n');
  } finally {
    t.cleanup();
  }
});

test('with --copy the rule and the block send the agent to the copy of the skill, by a path inside the project', () => {
  const t = workspace({ dirs: ['.cursor', '.codex'] });
  try {
    initProject({ root: t.root }, { copy: true });
    for (const text of [read(t.root, '.cursor/rules/unslop-godot.mdc'), read(t.root, 'AGENTS.md')]) {
      assert.match(text, /`node \.agents\/skills\/unslop-godot\/scripts\/unslop\.mjs scan --changed`/);
      assert.match(text, /`\.agents\/skills\/unslop-godot\/SKILL\.md`/);
      assert.ok(!text.includes(tmpdir()), 'nothing names this machine');
    }
  } finally {
    t.cleanup();
  }
});

// ----- the MCP entry -----------------------------------------------------------------------------

test('mergeMcpJson adds the server beside the others, keeps a server of the same name, and refuses what it cannot merge into', () => {
  const entry = files.mcpEntry('/x/unslop.mjs');
  assert.deepEqual(entry, { command: 'node', args: ['/x/unslop.mjs', 'mcp'] });
  const fresh = files.mergeMcpJson(null, entry);
  assert.deepEqual(fresh, { data: { mcpServers: { [SERVER_NAME]: entry } }, changed: true });
  const other = { theme: 'dark', mcpServers: { github: { command: 'gh-mcp' } } };
  const merged = files.mergeMcpJson(other, entry);
  assert.equal(merged.changed, true);
  assert.deepEqual(merged.data, { theme: 'dark', mcpServers: { github: { command: 'gh-mcp' }, [SERVER_NAME]: entry } });
  assert.deepEqual(other.mcpServers, { github: { command: 'gh-mcp' } }, 'the data that was passed in is not changed');
  const mine = { mcpServers: { [SERVER_NAME]: { command: 'my-wrapper' } } };
  assert.deepEqual(files.mergeMcpJson(mine, entry), { data: mine, changed: false });
  for (const bad of [[], null, 'x', 3]) {
    const r = files.mergeMcpJson({ mcpServers: bad }, entry);
    assert.equal(r.changed, false);
    assert.match(r.problem, /"mcpServers" entry that is not an object/);
  }
  assert.deepEqual(files.mergeMcpJson({}, entry).data, { mcpServers: { [SERVER_NAME]: entry } });
});

test('mergeCodexToml appends a table after what is there, in any state of its last line, and finds its own table', () => {
  const entry = files.mcpEntry('/x/unslop.mjs');
  const table = '[mcp_servers.unslop-godot]\ncommand = "node"\nargs = ["/x/unslop.mjs", "mcp"]\n';
  assert.equal(files.codexTable(entry), table);
  assert.deepEqual(files.mergeCodexToml(null, entry), { text: table, changed: true });
  assert.deepEqual(files.mergeCodexToml('', entry), { text: table, changed: true });
  assert.equal(files.mergeCodexToml('model = "x"\n', entry).text, `model = "x"\n\n${table}`);
  assert.equal(files.mergeCodexToml('model = "x"', entry).text, `model = "x"\n\n${table}`);
  assert.equal(files.mergeCodexToml('model = "x"\n\n', entry).text, `model = "x"\n\n${table}`);
  const other = '[mcp_servers.github]\ncommand = "gh"\n';
  assert.equal(files.mergeCodexToml(other, entry).text, `${other}\n${table}`);
  for (const have of [table, `[mcp_servers."unslop-godot"]\ncommand = "mine"\n`, `  [mcp_servers.unslop-godot]\ncommand = "mine"\n`]) {
    assert.deepEqual(files.mergeCodexToml(have, entry), { text: have, changed: false });
  }
  assert.equal(files.mergeCodexToml('[mcp_servers.unslop-godot-extra]\n', entry).changed, true, 'a longer name is another server');
  const windows = files.codexTable(files.mcpEntry('C:\\tools\\unslop "x".mjs'));
  assert.match(windows, /args = \["C:\\\\tools\\\\unslop \\"x\\"\.mjs", "mcp"\]/, 'backslashes and quotes are escaped');
});

test('--mcp writes the entry for each agent that is there, and nothing without the flag', () => {
  const t = workspace({ dirs: ['.claude', '.cursor', '.codex'] });
  try {
    const plain = initProject({ root: t.root }, { script: SCRIPT });
    assert.ok(!Object.keys(summary(plain)).some((p) => /mcp\.json$|config\.toml$/.test(p)), 'no MCP entry unless asked');
    const actions = initProject({ root: t.root }, { script: SCRIPT, mcp: true });
    const by = summary(actions);
    assert.equal(by['.mcp.json'], 'created');
    assert.equal(by['.cursor/mcp.json'], 'created');
    assert.equal(by['.codex/config.toml'], 'created');
    const entry = { command: 'node', args: [SCRIPT, 'mcp'] };
    assert.deepEqual(JSON.parse(read(t.root, '.mcp.json')), { mcpServers: { [SERVER_NAME]: entry } });
    assert.deepEqual(JSON.parse(read(t.root, '.cursor/mcp.json')), { mcpServers: { [SERVER_NAME]: entry } });
    assert.equal(read(t.root, '.codex/config.toml'), files.codexTable(entry));
    const before = tree(t.root);
    const again = initProject({ root: t.root }, { script: SCRIPT, mcp: true });
    assert.ok(Object.values(summary(again)).every((a) => a === 'unchanged'), JSON.stringify(summary(again)));
    assert.deepEqual(tree(t.root), before);
  } finally {
    t.cleanup();
  }
});

test('--mcp with --copy points each agent at the copy: Cursor by its workspace variable, the others by a path from the project', () => {
  const t = workspace({ dirs: ['.claude', '.cursor', '.codex'] });
  try {
    initProject({ root: t.root }, { copy: true, mcp: true });
    const rel = '.agents/skills/unslop-godot/scripts/unslop.mjs';
    assert.deepEqual(JSON.parse(read(t.root, '.mcp.json')).mcpServers[SERVER_NAME].args, [rel, 'mcp']);
    assert.deepEqual(JSON.parse(read(t.root, '.cursor/mcp.json')).mcpServers[SERVER_NAME].args, [`\${workspaceFolder}/${rel}`, 'mcp']);
    assert.match(read(t.root, '.codex/config.toml'), new RegExp(`args = \\["${rel.replaceAll('.', '\\.')}", "mcp"\\]`));
    assert.ok(existsSync(join(t.root, rel)), 'the path is a file that is there');
  } finally {
    t.cleanup();
  }
});

test('--mcp keeps the servers that are there and the text of the Codex file, and skips a file it cannot merge into', () => {
  const mcp = { mcpServers: { github: { command: 'gh-mcp', args: ['serve'] } }, other: 1 };
  const toml = 'model = "o3"\n\n[mcp_servers.github]\ncommand = "gh"\n';
  const t = workspace({ files: { '.mcp.json': JSON.stringify(mcp), '.cursor/mcp.json': '{ not json', '.codex/config.toml': toml } });
  try {
    const actions = initProject({ root: t.root }, { script: SCRIPT, mcp: true, claude: true });
    const by = summary(actions);
    assert.equal(by['.mcp.json'], 'updated');
    assert.equal(by['.cursor/mcp.json'], 'skipped');
    assert.equal(by['.codex/config.toml'], 'updated');
    const merged = JSON.parse(read(t.root, '.mcp.json'));
    assert.deepEqual(merged.mcpServers.github, mcp.mcpServers.github);
    assert.equal(merged.other, 1);
    assert.deepEqual(Object.keys(merged.mcpServers), ['github', SERVER_NAME]);
    assert.equal(read(t.root, '.cursor/mcp.json'), '{ not json');
    assert.ok(read(t.root, '.codex/config.toml').startsWith(`${toml}\n[mcp_servers.unslop-godot]`));
    assert.match(actions.find((a) => a.path === '.cursor/mcp.json').note, /^it is not valid JSON/);
  } finally {
    t.cleanup();
  }
});

test('--dry-run with --mcp and --codex writes nothing', () => {
  const t = workspace({ dirs: ['.claude', '.cursor', '.codex'] });
  try {
    const before = tree(t.root);
    const actions = initProject({ root: t.root }, { script: SCRIPT, mcp: true, dryRun: true });
    assert.ok(actions.filter((a) => /mcp\.json$|config\.toml$|AGENTS\.md$|\.mdc$/.test(a.path)).every((a) => a.action === 'would create'));
    assert.deepEqual(tree(t.root), before);
  } finally {
    t.cleanup();
  }
});

test('the command takes --codex and --mcp, and the server it wrote starts', async () => {
  const t = workspace();
  try {
    const r = await runCli(['init', t.root, '--codex', '--claude', '--mcp', '--no-color']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^created +AGENTS\.md +what Codex is told about Godot code$/m);
    assert.match(r.out, /^created +\.mcp\.json +the server that starts with "mcp"$/m);
    assert.match(r.out, /^created +\.codex\/config\.toml /m);
    const entry = JSON.parse(read(t.root, '.mcp.json')).mcpServers[SERVER_NAME];
    assert.equal(entry.command, 'node');
    assert.equal(entry.args[1], 'mcp');
    const json = JSON.parse((await runCli(['init', t.root, '--codex', '--mcp', '--dry-run', '--json'])).out);
    assert.ok(json.actions.every((a) => a.action === 'unchanged'), JSON.stringify(json.actions));
  } finally {
    t.cleanup();
  }
});

test('a project with only a Cursor folder gets Cursor files and nothing for Claude Code or Codex, with --copy and --mcp too', () => {
  const t = workspace({ dirs: ['.cursor'] });
  try {
    const actions = initProject({ root: t.root }, { copy: true, mcp: true });
    assert.deepEqual(actions.map((a) => a.path).filter((p) => /claude|codex|AGENTS|^\.mcp\.json$/.test(p)), [], 'no action for an agent that is not there');
    for (const name of ['.claude', '.codex', '.mcp.json', 'AGENTS.md']) assert.ok(!existsSync(join(t.root, name)), `${name} was not made`);
    const made = Object.keys(tree(t.root));
    for (const name of ['/.cursor/mcp.json', '/.cursor/hooks.json', '/.cursor/rules/unslop-godot.mdc']) assert.ok(made.includes(name), name);
    assert.ok(made.some((p) => p.startsWith('/.agents/skills/unslop-godot/')), 'the copy is there');
  } finally {
    t.cleanup();
  }
});

test('a Codex file that cannot be read is left alone: a folder where config.toml or AGENTS.md should be is skipped, not replaced', () => {
  const t = workspace({ dirs: ['.codex/config.toml', 'AGENTS.md'] });
  try {
    const actions = initProject({ root: t.root }, { script: SCRIPT, mcp: true, codex: true });
    const by = summary(actions);
    assert.equal(by['.codex/config.toml'], 'skipped');
    assert.equal(by['AGENTS.md'], 'skipped');
    for (const path of ['.codex/config.toml', 'AGENTS.md']) {
      assert.match(actions.find((a) => a.path === path).note, /^it cannot be read \(EISDIR\), so it was not touched$/, path);
      assert.ok(statSync(join(t.root, path)).isDirectory(), `${path} is still the folder it was`);
    }
  } finally {
    t.cleanup();
  }
});
