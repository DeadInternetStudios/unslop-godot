// `init`: set a project up for an agent. It must never overwrite what is there, never guess at a file
// it cannot read, and a second run must change nothing.

import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { git } from '../tools/lib/engine-source.mjs';
import { projectGodot } from './harness.mjs';
import { SKILL, fakeGodot, lib, runCli } from './helpers.mjs';

const initMod = await lib('init/init.mjs');
const { initProject, mergeHooks, claudeHooks, cursorHooks, TOML_TEMPLATE, SKILL_DIR } = initMod;

const SCRIPT = '/opt/tools/unslop-godot/scripts/unslop.mjs';

function workspace({ claude = false, cursor = false, files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-init-'));
  writeFileSync(join(root, 'project.godot'), projectGodot('4.2'));
  if (claude) mkdirSync(join(root, '.claude'));
  if (cursor) mkdirSync(join(root, '.cursor'));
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
      else out[p.slice(root.length).split(sep).join('/')] = e.isSymbolicLink() ? `-> ${readlinkSync(p)}` : readFileSync(p, 'utf8');
    }
  };
  walk(root);
  return out;
};

function checkClaudeSkill(root, actions) {
  const link = join(root, '.claude', 'skills', 'unslop-godot');
  const copy = join(root, '.agents', 'skills', 'unslop-godot');
  if (process.platform === 'win32' && !lstatSync(link).isSymbolicLink()) {
    // Accept a copy only when the OS really denies directory symlinks.
    assert.throws(() => symlinkSync(copy, join(root, 'test-link'), 'dir'), { code: 'EPERM' });
    assert.equal(actions.find((a) => a.path === '.claude/skills/unslop-godot').note, 'a copy (links are not allowed here)');
    assert.deepEqual(tree(link), tree(copy));
  } else {
    assert.equal(lstatSync(link).isSymbolicLink(), true);
    assert.equal(readlinkSync(link), join('..', '..', '.agents', 'skills', 'unslop-godot'), 'a relative link, so the project can move');
  }
  assert.equal(existsSync(join(link, 'SKILL.md')), true);
}

const summary = (actions) => Object.fromEntries(actions.map((a) => [a.path, a.action]));
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

test('the settings file is a template with one line switched on and every other line a comment', () => {
  const lines = TOML_TEMPLATE.split('\n').filter(Boolean);
  const live = lines.filter((l) => !l.startsWith('#'));
  assert.deepEqual(live, ['hook = "on"                           # "off" stops the agent hook from scanning after an edit']);
  for (const key of ['target', 'ignore', 'paths_exclude', 'min_confidence', 'fail_on', 'strict', 'godot_path']) assert.match(TOML_TEMPLATE, new RegExp(`^# ${key} = `, 'm'), key);
});

test('the template shows fail_on and strict at their defaults, so switching those lines on changes nothing', { skip: process.platform === 'win32' }, async () => {
  const shown = TOML_TEMPLATE.split('\n').filter((l) => /^# (fail_on|strict) = /.test(l)).map((l) => l.slice(2).replace(/\s+#.*$/, ''));
  assert.deepEqual(shown, ['fail_on = "error"', 'strict = false']);
  const t = workspace({ files: { 'warns.gd': 'extends Node\nfunc _process(delta):\n\tpass\n' } });
  const bin = mkdtempSync(join(tmpdir(), 'unslop-init-bin-'));
  try {
    const godot = fakeGodot(bin, { output: '' });
    const answers = async () => ({
      strict: JSON.parse((await runCli(['check', t.root, '--binary', godot, '--json'])).out).engine.strict,
      exit: (await runCli(['scan', t.root, '--json'])).code,
    });
    const before = await answers();
    writeFileSync(join(t.root, '.unslop.toml'), `${shown.join('\n')}\n`);
    assert.deepEqual(await answers(), before);
    assert.equal(before.strict, false);
    writeFileSync(join(t.root, 'broken.gd'), 'extends KinematicBody2D\n');
    const withError = await answers();
    assert.equal(withError.exit, 1, 'an error fails the scan with the shown fail_on');
    rmSync(join(t.root, '.unslop.toml'));
    assert.equal((await answers()).exit, 1, 'and without a settings file');
  } finally {
    t.cleanup();
    rmSync(bin, { recursive: true, force: true });
  }
});

test('a project with .claude and .cursor gets the settings file and both hooks, and says what it did', () => {
  const t = workspace({ claude: true, cursor: true });
  try {
    const actions = initProject({ root: t.root }, { script: SCRIPT });
    assert.deepEqual(summary(actions), { '.unslop.toml': 'created', '.claude/settings.json': 'created', '.cursor/hooks.json': 'created', '.cursor/rules/unslop-godot.mdc': 'created' });
    assert.equal(readFileSync(join(t.root, '.unslop.toml'), 'utf8'), TOML_TEMPLATE);

    const claude = json(join(t.root, '.claude', 'settings.json'));
    assert.deepEqual(claude.hooks, claudeHooks(`"${SCRIPT}"`));
    assert.equal(claude.hooks.SessionStart[0].hooks[0].command, `node "${SCRIPT}" hook session-start --host claude`);
    assert.equal(claude.hooks.PostToolUse[0].matcher, 'Write|Edit|MultiEdit');
    assert.equal(claude.hooks.PostToolUse[0].hooks[0].timeout, 20);

    const cursor = json(join(t.root, '.cursor', 'hooks.json'));
    assert.equal(cursor.version, 1);
    assert.deepEqual(cursor.hooks, cursorHooks(`"${SCRIPT}"`));
    assert.equal(cursor.hooks.postToolUse[0].command, `node "${SCRIPT}" hook post-edit --host cursor`);
    assert.equal(cursor.hooks.sessionStart[0].command, `node "${SCRIPT}" hook session-start --host cursor`);
    assert.match(actions[1].note, /the path points at this machine, add --copy to commit the setup/);
  } finally {
    t.cleanup();
  }
});

test('a second run changes nothing, byte for byte, and every line says unchanged', () => {
  const t = workspace({ claude: true, cursor: true });
  try {
    initProject({ root: t.root }, { script: SCRIPT });
    const before = tree(t.root);
    const again = initProject({ root: t.root }, { script: SCRIPT });
    assert.deepEqual(summary(again), { '.unslop.toml': 'unchanged', '.claude/settings.json': 'unchanged', '.cursor/hooks.json': 'unchanged', '.cursor/rules/unslop-godot.mdc': 'unchanged' });
    assert.deepEqual(tree(t.root), before);
  } finally {
    t.cleanup();
  }
});

test('what was there already is kept: the project\'s settings, the user\'s other hooks and other keys', () => {
  const own = '# mine\ntarget = "4.3"\n';
  const settings = { permissions: { allow: ['Bash(ls)'] }, hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo ran' }] }], Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } };
  const cursor = { version: 1, hooks: { beforeShellExecution: [{ command: './audit.sh' }] }, somethingElse: true };
  const t = workspace({ claude: true, cursor: true, files: { '.unslop.toml': own, '.claude/settings.json': JSON.stringify(settings), '.cursor/hooks.json': JSON.stringify(cursor) } });
  try {
    const actions = initProject({ root: t.root }, { script: SCRIPT });
    assert.deepEqual(summary(actions), { '.unslop.toml': 'unchanged', '.claude/settings.json': 'updated', '.cursor/hooks.json': 'updated', '.cursor/rules/unslop-godot.mdc': 'created' });
    assert.equal(readFileSync(join(t.root, '.unslop.toml'), 'utf8'), own, 'the settings file is not even rewritten');
    const claude = json(join(t.root, '.claude', 'settings.json'));
    assert.deepEqual(claude.permissions, settings.permissions);
    assert.deepEqual(claude.hooks.Stop, settings.hooks.Stop);
    assert.equal(claude.hooks.PostToolUse.length, 2, 'their hook first, ours added');
    assert.equal(claude.hooks.PostToolUse[0].hooks[0].command, 'echo ran');
    assert.match(claude.hooks.PostToolUse[1].hooks[0].command, /hook post-edit --host claude$/);
    const cur = json(join(t.root, '.cursor', 'hooks.json'));
    assert.equal(cur.somethingElse, true);
    assert.deepEqual(cur.hooks.beforeShellExecution, [{ command: './audit.sh' }]);
    assert.equal(cur.hooks.postToolUse.length, 1);
    const once = tree(t.root);
    assert.deepEqual(summary(initProject({ root: t.root }, { script: SCRIPT })), { '.unslop.toml': 'unchanged', '.claude/settings.json': 'unchanged', '.cursor/hooks.json': 'unchanged', '.cursor/rules/unslop-godot.mdc': 'unchanged' });
    assert.deepEqual(tree(t.root), once);
  } finally {
    t.cleanup();
  }
});

test('a hook that is ours is found even when it was changed by hand or written with other quoting', () => {
  const ours = (command, matcher = 'Write') => [{ matcher, hooks: [{ type: 'command', command }] }];
  for (const command of [`node "/x/unslop.mjs" hook post-edit --host claude`, 'node /x/unslop.mjs hook post-edit', 'node "$CLAUDE_PROJECT_DIR/.agents/skills/unslop-godot/scripts/unslop.mjs" hook post-edit --host claude']) {
    const { hooks, changed } = mergeHooks({ PostToolUse: ours(command) }, { PostToolUse: ours('node "/y/unslop.mjs" hook post-edit --host claude') });
    assert.equal(changed, false, command);
    assert.equal(hooks.PostToolUse.length, 1);
  }
  const { hooks, changed } = mergeHooks({ PostToolUse: ours('node other-tool.mjs hook post-edit') }, { PostToolUse: ours('node "/y/unslop.mjs" hook post-edit --host claude') });
  assert.equal(changed, true, 'another tool\'s hook is not ours');
  assert.equal(hooks.PostToolUse.length, 2);
  const fresh = mergeHooks({}, { SessionStart: ours('node "/y/unslop.mjs" hook session-start --host claude') });
  assert.equal(fresh.changed, true);
  assert.deepEqual(Object.keys(fresh.hooks), ['SessionStart']);
});

test('a settings file that cannot be read is left alone and reported, and the rest is still done', () => {
  const t = workspace({ claude: true, cursor: true, files: { '.claude/settings.json': '{ "hooks": {', '.cursor/hooks.json': '{"version":1,"hooks":[]}' } });
  try {
    const before = tree(t.root);
    const actions = initProject({ root: t.root }, { script: SCRIPT });
    assert.deepEqual(summary(actions), { '.unslop.toml': 'created', '.claude/settings.json': 'skipped', '.cursor/hooks.json': 'skipped', '.cursor/rules/unslop-godot.mdc': 'created' });
    assert.match(actions[1].note, /^it is not valid JSON \(.*\), so it was not touched$/);
    assert.match(actions[2].note, /^it has a "hooks" entry that is not an object, so it was not touched$/);
    const after = tree(t.root);
    assert.equal(after['/.claude/settings.json'], before['/.claude/settings.json']);
    assert.equal(after['/.cursor/hooks.json'], before['/.cursor/hooks.json']);
    const array = workspace({ claude: true, files: { '.claude/settings.json': '[1,2]' } });
    try {
      assert.match(initProject({ root: array.root }, { script: SCRIPT })[1].note, /^it is not a JSON object/);
    } finally {
      array.cleanup();
    }
  } finally {
    t.cleanup();
  }
});

test('--dry-run writes nothing and says what it would do', () => {
  const t = workspace({ claude: true, cursor: true });
  try {
    const before = tree(t.root);
    const actions = initProject({ root: t.root }, { script: SCRIPT, dryRun: true });
    assert.deepEqual(summary(actions), { '.unslop.toml': 'would create', '.claude/settings.json': 'would create', '.cursor/hooks.json': 'would create', '.cursor/rules/unslop-godot.mdc': 'would create' });
    assert.deepEqual(tree(t.root), before);
    const copied = initProject({ root: t.root }, { script: SCRIPT, dryRun: true, copy: true });
    assert.equal(summary(copied)['.agents/skills/unslop-godot'], 'would create');
    assert.equal(summary(copied)['.claude/skills/unslop-godot'], 'would create');
    assert.deepEqual(tree(t.root), before, 'a dry run of --copy copies nothing either');
  } finally {
    t.cleanup();
  }
});

test('with no .claude or .cursor folder only the settings file is made, and an explicit flag makes the rest', () => {
  const t = workspace();
  try {
    assert.deepEqual(summary(initProject({ root: t.root }, { script: SCRIPT })), { '.unslop.toml': 'created' });
    assert.equal(existsSync(join(t.root, '.claude')), false);
    assert.equal(existsSync(join(t.root, '.cursor')), false);
    const claude = initProject({ root: t.root }, { script: SCRIPT, claude: true });
    assert.deepEqual(summary(claude), { '.unslop.toml': 'unchanged', '.claude/settings.json': 'created' });
    assert.equal(existsSync(join(t.root, '.cursor')), false);
    const cursor = initProject({ root: t.root }, { script: SCRIPT, cursor: true });
    assert.equal(summary(cursor)['.cursor/hooks.json'], 'created');
  } finally {
    t.cleanup();
  }
});

test('--copy puts the skill in the project, links it for Claude Code and points the hooks at the copy', () => {
  const t = workspace({ claude: true, cursor: true });
  try {
    const actions = initProject({ root: t.root }, { copy: true });
    assert.deepEqual(summary(actions), {
      '.unslop.toml': 'created',
      '.agents/skills/unslop-godot': 'created',
      '.claude/skills/unslop-godot': 'created',
      '.claude/settings.json': 'created',
      '.cursor/hooks.json': 'created',
      '.cursor/rules/unslop-godot.mdc': 'created',
    });
    const copy = join(t.root, '.agents', 'skills', 'unslop-godot');
    assert.ok(existsSync(join(copy, 'SKILL.md')));
    assert.ok(existsSync(join(copy, 'scripts', 'unslop.mjs')));
    assert.ok(existsSync(join(copy, 'facts', 'manifest.json')), 'the facts go with it');
    checkClaudeSkill(t.root, actions);

    const claude = json(join(t.root, '.claude', 'settings.json'));
    assert.equal(claude.hooks.PostToolUse[0].hooks[0].command, 'node "$CLAUDE_PROJECT_DIR/.agents/skills/unslop-godot/scripts/unslop.mjs" hook post-edit --host claude');
    const cursor = json(join(t.root, '.cursor', 'hooks.json'));
    assert.equal(cursor.hooks.sessionStart[0].command, 'node .agents/skills/unslop-godot/scripts/unslop.mjs hook session-start --host cursor');
    assert.ok(!JSON.stringify([claude, cursor]).includes(SKILL_DIR), 'nothing in the settings names this machine\'s install');
    assert.ok(!JSON.stringify([claude, cursor]).includes(tmpdir()), 'nor the temp folder');
    assert.ok(!actions.some((a) => /this machine/.test(a.note)));

    const again = initProject({ root: t.root }, { copy: true });
    assert.deepEqual(Object.values(summary(again)), ['unchanged', 'unchanged', 'unchanged', 'unchanged', 'unchanged', 'unchanged']);
  } finally {
    t.cleanup();
  }
});

test('the copy runs by itself: it imports nothing from outside its own folder', async () => {
  const t = workspace({ claude: true });
  try {
    initProject({ root: t.root }, { copy: true });
    const copy = join(t.root, '.agents', 'skills', 'unslop-godot');
    const { main } = await import(pathToFileURL(join(copy, 'scripts', 'lib', 'cli', 'main.mjs')).href);
    const { io } = await import(pathToFileURL(join(copy, 'scripts', 'lib', 'cli', 'io.mjs')).href);
    const out = [];
    const saved = io.out;
    io.out = (chunk) => { out.push(String(chunk)); return true; };
    try {
      assert.equal(await main(['lookup', 'move_and_slide', '--project', t.root]), 0);
    } finally {
      io.out = saved;
    }
    assert.match(out.join(''), /move_and_slide is a member of CharacterBody3D, CharacterBody2D in Godot 4\.2/);
  } finally {
    t.cleanup();
  }
});

test('an older copy is kept until --update, a copy that is the same is left alone, a folder that is not a link stays', () => {
  const t = workspace({ claude: true, files: { '.claude/skills/unslop-godot/notes.txt': 'mine' } });
  try {
    initProject({ root: t.root }, { copy: true });
    const copy = join(t.root, '.agents', 'skills', 'unslop-godot');
    const skillMd = join(copy, 'SKILL.md');
    const mine = /^\s*version:\s*"?([\w.-]+)"?/m.exec(readFileSync(join(SKILL, 'SKILL.md'), 'utf8'))?.[1];
    writeFileSync(skillMd, readFileSync(skillMd, 'utf8').replace(/^(\s*version:\s*)"?[\w.-]+"?/m, '$1"0.0.1"'));
    writeFileSync(join(copy, 'extra.txt'), 'only in the old copy');

    const kept = initProject({ root: t.root }, { copy: true });
    const keptCopy = kept.find((a) => a.path === '.agents/skills/unslop-godot');
    assert.equal(keptCopy.action, 'unchanged');
    assert.match(keptCopy.note, new RegExp(`an older copy \\(0\\.0\\.1\\) stays; init --copy --update replaces it with ${mine}`));
    assert.ok(existsSync(join(copy, 'extra.txt')));

    const updated = initProject({ root: t.root }, { copy: true, update: true });
    const replaced = updated.find((a) => a.path === '.agents/skills/unslop-godot');
    assert.equal(replaced.action, 'updated');
    assert.equal(replaced.note, `from 0.0.1 to ${mine}`);
    assert.equal(existsSync(join(copy, 'extra.txt')), false);

    const link = updated.find((a) => a.path === '.claude/skills/unslop-godot');
    assert.equal(link.action, 'unchanged');
    assert.match(link.note, /a folder is there already; it was left alone/);
    assert.equal(readFileSync(join(t.root, '.claude', 'skills', 'unslop-godot', 'notes.txt'), 'utf8'), 'mine');
  } finally {
    t.cleanup();
  }
});

test('agent files go to the workspace (the git repository above a project that is in a sub folder), the settings stay in the project', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'unslop-init-repo-'));
  try {
    mkdirSync(join(repo, 'game'));
    mkdirSync(join(repo, '.claude'));
    writeFileSync(join(repo, 'game', 'project.godot'), projectGodot('4.2'));
    await git(repo, ['init', '-q']);

    const r = await runCli(['init', join(repo, 'game'), '--no-color']);
    assert.equal(r.code, 0, r.err);
    assert.equal(existsSync(join(repo, 'game', '.unslop.toml')), true);
    assert.equal(existsSync(join(repo, '.claude', 'settings.json')), true, 'Claude Code reads .claude where it was started');
    assert.equal(existsSync(join(repo, 'game', '.claude')), false);
    assert.match(r.out, /\(agent files go in .*unslop-init-repo-/);

    const copied = await runCli(['init', join(repo, 'game'), '--copy']);
    assert.equal(copied.code, 0, copied.err);
    assert.equal(existsSync(join(repo, '.agents', 'skills', 'unslop-godot', 'SKILL.md')), true);
    assert.equal(json(join(repo, '.claude', 'settings.json')).hooks.SessionStart.length, 1, 'one hook, not two, after the second run');

    const named = await runCli(['init', join(repo, 'game'), '--workspace', join(repo, 'game'), '--cursor']);
    assert.equal(named.code, 0, named.err);
    assert.equal(existsSync(join(repo, 'game', '.cursor', 'hooks.json')), true, '--workspace says where the agent files go');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('the command: a table of what was done, --json for a program, exit code 1 when something was skipped, 2 outside a project', async () => {
  const t = workspace({ claude: true, files: { '.cursor/hooks.json': 'nope' } });
  const nowhere = mkdtempSync(join(tmpdir(), 'unslop-init-nowhere-'));
  try {
    const r = await runCli(['init', t.root, '--dry-run', '--cursor']);
    assert.equal(r.code, 1, 'a skipped file is a thing the user must look at');
    const lines = r.out.trim().split('\n');
    assert.match(lines[0], /^unslop-godot init: .*unslop-init-/);
    assert.match(r.out, /^would create {2}\.unslop\.toml {2}every setting is commented out except the hook$/m);
    assert.match(r.out, /^would create {2}\.claude\/settings\.json /m);
    assert.match(r.out, /^skipped {7}\.cursor\/hooks\.json {2}it is not valid JSON/m);
    assert.match(r.out, /Nothing was written \(--dry-run\)\.\n$/);

    const fresh = workspace({ claude: true });
    try {
      const j = await runCli(['init', fresh.root, '--json', '--dry-run']);
      const doc = JSON.parse(j.out);
      assert.equal(doc.dry_run, true);
      assert.equal(doc.project, realpathSync(fresh.root));
      assert.deepEqual(doc.actions.map((a) => [a.path, a.action]), [['.unslop.toml', 'would create'], ['.claude/settings.json', 'would create']]);
      assert.equal(j.code, 0);
    } finally {
      fresh.cleanup();
    }

    const plain = workspace();
    try {
      const none = await runCli(['init', plain.root]);
      assert.match(none.out, /No \.claude, \.cursor or \.codex folder here, and no AGENTS\.md, so no agent was set up\. Run /);
      assert.ok(none.out.includes(` init ${plain.root} again, adding --claude, --cursor or --codex for the agent you use.`), `the line names the folder it was given:\n${none.out}`);
    } finally {
      plain.cleanup();
    }

    const outside = await runCli(['init', nowhere]);
    assert.equal(outside.code, 2);
    assert.match(outside.err, /no project\.godot at or above .*unslop-init-nowhere-/);
    await assert.rejects(runCli(['init', t.root, '--frobnicate']), /unknown option --frobnicate/, 'the entry point prints it and exits 2');
  } finally {
    rmSync(nowhere, { recursive: true, force: true });
    t.cleanup();
  }
});

test('nothing in init touches a .gitignore, an addons folder or the engine\'s own files', () => {
  const t = workspace({ claude: true, cursor: true, files: { '.gitignore': '*.import\n', 'addons/plug/plugin.cfg': '[plugin]\n', '.godot/x': 'cache' } });
  try {
    const before = tree(t.root);
    initProject({ root: t.root }, { script: SCRIPT });
    const after = tree(t.root);
    for (const key of ['/.gitignore', '/addons/plug/plugin.cfg', '/.godot/x', '/project.godot']) assert.equal(after[key], before[key], key);
    assert.deepEqual(Object.keys(after).filter((k) => !(k in before)).sort(), ['/.claude/settings.json', '/.cursor/hooks.json', '/.cursor/rules/unslop-godot.mdc', '/.unslop.toml']);
  } finally {
    t.cleanup();
  }
});

test('--copy does not copy the skill into itself', () => {
  const t = workspace();
  try {
    const actions = initProject({ root: t.root }, { workspace: SKILL_DIR, copy: true, dryRun: true });
    const copy = actions.find((a) => a.path === '.agents/skills/unslop-godot');
    assert.equal(copy.action, 'skipped');
    assert.match(copy.note, /this is the skill itself; run init in a project, not in the tool's own folder/);
    assert.equal(existsSync(join(SKILL_DIR, '.agents')), false, 'nothing was made in the skill folder');
  } finally {
    t.cleanup();
  }
});

test('--dry-run with --update says it would replace an older copy, and leaves it as it is', () => {
  const t = workspace({ claude: true });
  try {
    initProject({ root: t.root }, { copy: true });
    const copy = join(t.root, '.agents', 'skills', 'unslop-godot');
    const skillMd = join(copy, 'SKILL.md');
    writeFileSync(skillMd, readFileSync(skillMd, 'utf8').replace(/^(\s*version:\s*)"?[\w.-]+"?/m, '$1"0.0.1"'));
    writeFileSync(join(copy, 'extra.txt'), 'only in the old copy');
    const before = tree(t.root);
    const actions = initProject({ root: t.root }, { copy: true, update: true, dryRun: true });
    const replaced = actions.find((a) => a.path === '.agents/skills/unslop-godot');
    assert.equal(replaced.action, 'would update');
    assert.match(replaced.note, /^from 0\.0\.1 to /);
    assert.deepEqual(tree(t.root), before);
  } finally {
    t.cleanup();
  }
});

test('--copy for Claude Code makes the .claude folder when only the flag asks for it', () => {
  const t = workspace();
  try {
    const actions = initProject({ root: t.root }, { copy: true, claude: true });
    assert.equal(summary(actions)['.claude/skills/unslop-godot'], 'created');
    checkClaudeSkill(t.root, actions);
    assert.equal(existsSync(join(t.root, '.claude', 'settings.json')), true);
  } finally {
    t.cleanup();
  }
});

test('where links are not allowed the skill is copied for Claude Code instead, and the note says so', () => {
  const t = workspace({ claude: true });
  try {
    const refuse = () => { throw new Error('EPERM: operation not permitted, symlink'); };
    const actions = initProject({ root: t.root }, { copy: true, symlink: refuse });
    const link = actions.find((a) => a.path === '.claude/skills/unslop-godot');
    assert.equal(link.action, 'created');
    assert.equal(link.note, 'a copy (links are not allowed here)');
    const folder = join(t.root, '.claude', 'skills', 'unslop-godot');
    assert.equal(lstatSync(folder).isSymbolicLink(), false);
    assert.equal(lstatSync(folder).isDirectory(), true);
    assert.ok(existsSync(join(folder, 'SKILL.md')));
    assert.ok(existsSync(join(folder, 'scripts', 'lib', 'cli', 'main.mjs')), 'the whole skill, not one file');
    assert.ok(existsSync(join(folder, 'facts', 'manifest.json')));
    const again = initProject({ root: t.root }, { copy: true, symlink: refuse });
    assert.equal(again.find((a) => a.path === '.claude/skills/unslop-godot').action, 'unchanged');
  } finally {
    t.cleanup();
  }
});

test('the command passes --claude, --copy and --update on, and speaks of a dry run only when it was one', async () => {
  const t = workspace();
  try {
    const plain = await runCli(['init', t.root]);
    assert.match(plain.out, /No \.claude, \.cursor or \.codex folder here, and no AGENTS\.md, so no agent was set up\./);
    assert.ok(!/Nothing was written/.test(plain.out));
    const claude = await runCli(['init', t.root, '--claude']);
    assert.equal(existsSync(join(t.root, '.claude', 'settings.json')), true, '--claude makes the folder');
    assert.ok(!/so no agent was set up/.test(claude.out), 'a hook was set up, so it does not say that none was');
    assert.ok(!/Nothing was written/.test(claude.out));
    await runCli(['init', t.root, '--copy']);
    const copy = join(t.root, '.agents', 'skills', 'unslop-godot');
    const skillMd = join(copy, 'SKILL.md');
    writeFileSync(skillMd, readFileSync(skillMd, 'utf8').replace(/^(\s*version:\s*)"?[\w.-]+"?/m, '$1"0.0.1"'));
    writeFileSync(join(copy, 'extra.txt'), 'only in the old copy');
    const kept = await runCli(['init', t.root, '--copy']);
    assert.match(kept.out, /an older copy \(0\.0\.1\) stays; init --copy --update replaces it with /);
    assert.equal(existsSync(join(copy, 'extra.txt')), true);
    const updated = await runCli(['init', t.root, '--copy', '--update']);
    assert.match(updated.out, /^updated +\.agents\/skills\/unslop-godot +from 0\.0\.1 to /m);
    assert.equal(existsSync(join(copy, 'extra.txt')), false);
  } finally {
    t.cleanup();
  }
});
