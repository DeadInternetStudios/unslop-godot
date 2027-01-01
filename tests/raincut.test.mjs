import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FIXTURES, lib, runCli } from './helpers.mjs';

const { parsePlaytestPlan } = await lib('engine/playtest-plan.mjs');
const { runGodot } = await lib('engine/oracle.mjs');
const engine = process.env.UNSLOP_ENGINE_TESTS;
const gameTest = { skip: !engine, timeout: 310_000 };

async function starter(t) {
  const temp = mkdtempSync(join(tmpdir(), 'unslop-raincut-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const result = await runCli(['new', 'Night school', '--json'], { cwd: temp });
  assert.equal(result.code, 0, result.err);
  return JSON.parse(result.out);
}

test('the starter has a self-contained scene, sound, notices, and a playable campaign plan', async (t) => {
  const { project, files } = await starter(t);
  for (const name of ['LICENSE', 'project.godot', 'rivals.gd', 'main.gd', 'main.tscn', 'combat.gd',
    'hud.gd', 'stage.tscn', 'sparks.gd', 'letters.fnt', 'paint.png', 'sounds/raincut.mp3',
    'addons/wet_pixels/stage.gd', 'addons/wet_pixels/LICENSE', 'shrine.plan']) {
    assert.ok(files.includes(name), name);
  }
  // Keep the artist's workspace out of both the skill and the editable game.
  assert.deepEqual(files.filter((file) => /\.(?:png|webp|gif|jpe?g|bmp|tga|svg|psd|kra|ora)$/i.test(file)), [
    'icon.png', 'letters.png', 'paint.png', 'response.png', 'slope.png', 'title.png',
  ]);
  for (const file of files) {
    assert.doesNotMatch(file, /(?:^|\/)\.godot\/|\.(?:aseprite|ase|zip|log|import|uid)$/i);
    if (!/\.(?:gd|tscn|godot)$/.test(file)) continue;
    const source = readFileSync(join(project, file), 'utf8');
    assert.doesNotMatch(source, /\/Users\/|\/home\//);
    for (const [, path] of source.matchAll(/"res:\/\/([^"]+)"/g)) assert.ok(files.includes(path), file + ' needs ' + path);
  }
  // Both contact sounds start on impact. A long lead-in can make a counter
  // sound like it belongs to the next stroke, even when the rules pass.
  for (const [file, ticks] of [['cut.wav', 5], ['steel.wav', 7]]) {
    const sound = readFileSync(join(project, 'sounds', file));
    const fmt = sound.indexOf('fmt ') + 8;
    const data = sound.indexOf('data') + 8;
    assert.ok(fmt >= 8 && data > fmt && sound.readUInt16LE(fmt) === 1 && sound.readUInt16LE(fmt + 14) === 16, file + ' is 16-bit PCM');
    const stop = data + Math.floor(sound.readUInt32LE(fmt + 4) * ticks / 60) * sound.readUInt16LE(fmt + 12);
    const end = data + sound.readUInt32LE(data - 4);
    let impact = 0;
    let peak = 0;
    for (let i = data; i < end; i += 2) {
      peak = Math.max(peak, Math.abs(sound.readInt16LE(i)));
      if (i < stop) impact = peak;
    }
    assert.ok(peak > 0 && impact >= peak / 2, file + ' should sound during hit stop');
  }
  const plan = parsePlaytestPlan({ plan: join(project, 'shrine.plan') });
  assert.ok(plan.some((s) => s.verb === 'see' && s.value === 'Shrine cleared'));
  assert.equal(plan.filter((s) => s.verb === 'press' && s.value === 'cut').length, 3, 'one stroke per rival');
  assert.ok(plan.some((s) => s.verb === 'press' && s.value === 'dash'));
  assert.ok(plan.some((s) => s.verb === 'paused' && s.value === 'true'));
  const check = await runCli(['scan', project, '--json']);
  assert.equal(check.code, 0, check.err || check.out);
  assert.deepEqual(JSON.parse(check.out).findings, []);
});

async function play(project, args) {
  const binary = engine === '1' ? [] : ['--binary', engine];
  const result = await runCli(['playtest', project, '--json', '--timeout', '120', ...binary, ...args]);
  assert.equal(result.code, 0, result.err || result.out);
  const { playtest } = JSON.parse(result.out);
  assert.equal(playtest.outcome, 'pass');
  assert.equal(playtest.steps.length, playtest.requested);
  assert.deepEqual(playtest.engine_errors, []);
  assert.equal(existsSync(join(project, '.godot')), false);
  assert.equal(existsSync(join(project, '.unslop')), false);
  return playtest;
}

test('Raincut 4.8 wins the three duels and replays using only the shipped plan', gameTest, async (t) => {
  const { project } = await starter(t);
  const before = readdirSync(project, { recursive: true }).sort();
  const report = await play(project, ['--plan', join(project, 'shrine.plan')]);
  assert.ok(report.screen.controls.some((c) => c.text === 'Ash Guard'));
  assert.deepEqual(readdirSync(project, { recursive: true }).sort(), before);
});

test('Raincut 4.8 restarts a defeated campaign and keeps settings across modes', gameTest, async (t) => {
  const { project } = await starter(t);
  const steps = [
    'click How to play', 'click Blood on', 'see Blood off', 'click Sound on', 'see Sound off', 'click Back',
    'press ui_accept', 'wait 280', 'see You fell', 'click New run', 'see Ash Guard', 'see Duel 1 / 3',
    'see Parry now', 'press parry', 'see Cut now', 'press cut', 'see Duel won', 'click Next duel',
    'see Pale Fox', 'see Duel 2 / 3', 'wait 280', 'see You fell', 'click New run', 'see Ash Guard', 'see Duel 1 / 3',
    'press pause', 'paused true', 'click End run', 'paused false', 'click Survival', 'see Wave 1',
    'click Pause', 'see Blood off', 'see Sound off', 'click Resume', 'paused false',
    'click Pause', 'click End run', 'click Draw blade', 'see Parry now', 'see You fell',
  ];
  const report = await play(project, steps.flatMap((step) => ['--step', step]));
  const buttons = report.screen.controls.filter((c) => c.type === 'Button').map((c) => c.text);
  assert.ok(buttons.includes('New run'));
  assert.equal(buttons.includes('Retry duel'), false);
});

test('Raincut 4.8 resolves attack windows, hit stop and 15 seeded survival waves', gameTest, async (t) => {
  const { project } = await starter(t);
  copyFileSync(join(FIXTURES, 'raincut', 'check_duel.gd'), join(project, 'check_duel.gd'));
  const binary = engine === '1' ? process.env.GODOT_BIN : engine;
  assert.ok(binary, 'Set UNSLOP_ENGINE_TESTS to the Godot 4.8 executable');
  const result = await runGodot(binary, ['--path', project, '--script', 'res://check_duel.gd'], { cwd: project });
  assert.equal(result.code, 0, result.out);
  assert.doesNotMatch(result.out, /(?:SCRIPT )?ERROR:/);
  assert.match(result.out, /Raincut combat checks finished with 0 failures/);
});
