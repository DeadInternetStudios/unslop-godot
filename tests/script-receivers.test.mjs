// A001 on a member a project script lacks names the script the way the reader wrote it: the autoload's
// name for an autoload, the class_name for a class, the file for a script with neither. It used to say
// "`Node.x` is not in the Godot API" for an autoload without a class_name, which points at the wrong place.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { runCli } from './helpers.mjs';

const dirs = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const CONFIG = `config_version=5

[application]
config/features=PackedStringArray("4.3")

[autoload]
game="*res://game.gd"
Stats="*res://stats.gd"
`;

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-receivers-'));
  dirs.push(root);
  writeFileSync(join(root, 'project.godot'), CONFIG);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

const a001 = async (root) => JSON.parse((await runCli(['scan', root, '--json'])).out).findings.filter((f) => f.rule === 'A001');

const AUTOLOADS = {
  'game.gd': 'extends Node\n\nvar score = 0\n',
  'stats.gd': 'class_name StatsKeeper\nextends Node\n\nvar kills = 0\n',
};

test('an autoload without a class_name is named by its autoload name', async () => {
  const found = await a001(project({ ...AUTOLOADS, 'player.gd': 'extends Node\n\nfunc _ready() -> void:\n\tprint(game.player_weapon)\n' }));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /^`player_weapon` is not a member of `game`, of what it extends \(Node\), or of any script that extends it\.$/);
  assert.match(found[0].fix.recipe, /^Declare it in game, or use a member it has\.$/);
  assert.equal(found[0].severity, 'error');
});

test('an autoload with a class_name is named by the class', async () => {
  const found = await a001(project({ ...AUTOLOADS, 'player.gd': 'extends Node\n\nfunc _ready() -> void:\n\tprint(Stats.deaths)\n' }));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /^`deaths` is not a member of `StatsKeeper`/);
});

test('a script with neither is named by its file', async () => {
  const found = await a001(project({
    ...AUTOLOADS,
    'helper.gd': 'extends Node\n\nvar ok = 1\n',
    'player.gd': 'extends Node\n\nconst Helper = preload("res://helper.gd")\n\nfunc _ready() -> void:\n\tvar h := Helper.new()\n\tprint(h.missing)\n',
  }));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /^`missing` is not a member of `helper\.gd`/);
});

test('a member the autoload declares is not reported', async () => {
  const found = await a001(project({ ...AUTOLOADS, 'player.gd': 'extends Node\n\nfunc _ready() -> void:\n\tprint(game.score, Stats.kills)\n' }));
  assert.deepEqual(found, []);
});
