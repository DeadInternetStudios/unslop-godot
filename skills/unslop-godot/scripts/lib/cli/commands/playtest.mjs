import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findGodotBinaries, namedSkipSentences } from '../../engine/oracle.mjs';
import { playtestProject } from '../../engine/playtest.mjs';
import { parsePlaytestPlan } from '../../engine/playtest-plan.mjs';
import { resolveScene } from '../../engine/probe.mjs';
import { readProject } from '../../project/godot-config.mjs';
import { documentJson } from '../../schema.mjs';
import { printable } from '../../util/printable.mjs';
import { resolveVersions } from '../../version.mjs';
import { parseArgs } from '../args.mjs';
import { openFromArgs, packageVersion } from '../context.mjs';
import { io } from '../io.mjs';
import { SPECS } from '../specs.mjs';

const line = (s) => printable(s).replace(/[\n\t]/g, ' ');

function entryScene(project, explicit) {
  let named = explicit;
  if (!named && project.config.setting('application', 'config/disable_project_settings_override') !== 'true'
      && project.assets.hasFile('res://override.cfg')) {
    named = readProject(readFileSync(join(project.root, 'override.cfg'), 'utf8')).mainScene;
  }
  named ??= project.config.mainScene;
  if (named?.startsWith('uid://')) named = project.assets.uidTarget(named) ?? named;
  // The text scene index doesn't include binary PackedScenes. Godot can load them directly.
  const res = named && project.assets.localize(named);
  if (res?.endsWith('.scn') && project.assets.hasFile(res)) return { res };
  return resolveScene(project, named);
}

export function playtestText(test, binary) {
  const out = [`Godot ${binary.version} · ${line(test.scene)} · headless copy`];
  for (const [i, step] of test.steps.entries()) {
    out.push(`${step.ok ? '  OK' : 'FAIL'}  ${i + 1}. ${line(step.step)}  ·  ${line(step.detail)}`);
  }
  for (const note of test.notes.filter(Boolean)) out.push(line(note));
  for (const e of test.engine_errors.slice(0, 5)) out.push(`ERROR  ${line(e.at)}  ${line(e.message)}`);
  if (test.engine_errors.length > 5) out.push('More engine errors in --json.');
  const screen = test.screen;
  if (screen) {
    out.push(`Scene  ${line(screen.scene || '(changing)')} · ${screen.paused ? 'paused' : 'running'}`);
    if (test.outcome !== 'pass' || !['see', 'scene', 'paused'].includes(test.steps.at(-1)?.step.split(' ')[0])) {
      for (const c of screen.controls) {
        out.push(`  ${line(c.type)}${c.text ? ' ' + JSON.stringify(line(c.text)) : ''}${c.disabled ? ' (disabled)' : ''}  ${line(c.path)}`);
      }
      if (screen.omitted) out.push(`  …and ${screen.omitted} more controls.`);
      if (!screen.controls.length) out.push('  No visible buttons or labels in the main viewport.');
    }
  }
  if (test.outcome === 'inspect') out.push('Inspected only. Try --step "click Play" followed by --step "see Ready" with your game’s text.');
  else if (test.outcome === 'incomplete') out.push('INCOMPLETE  No verdict.');
  else {
    out.push(`${test.outcome.toUpperCase()}  ${test.steps.filter((s) => s.ok).length}/${test.requested} steps succeeded.`);
    if (test.outcome === 'pass' && !test.steps.some((s) => /^(see|scene|paused) /.test(s.step))) {
      out.push('Inputs only. Add a see, scene or paused step to check the outcome.');
    }
  }
  return out.join('\n');
}

export async function playtest(argv, { findBinaries = findGodotBinaries, play = playtestProject } = {}) {
  const args = parseArgs(argv, SPECS.playtest);
  const { opts } = args;
  if (args._[0] === '') throw new Error('Give the game folder, or omit it to use the current folder.');
  const plan = parsePlaytestPlan(opts);
  const timeout = Number(opts.timeout ?? 60);
  if (!Number.isFinite(timeout) || timeout < 5 || timeout > 600) throw new Error('--timeout takes 5 to 600 seconds.');
  if (args._.length && opts.project) throw new Error('Give the game folder once, as a path or with --project.');
  const { project } = openFromArgs(args, { command: 'playtest' });
  if (project.config.isGodot3) throw new Error('playtest needs a Godot 4 project.');
  const scene = entryScene(project, opts.scene);
  if (scene.error) throw new Error(scene.error);

  const explicit = opts.binary ?? project.userConfig?.godotPath;
  const skipped = [];
  let binaries = findBinaries({ explicit, search: !explicit, onSkip: (path, why) => skipped.push({ path, why }) });
  if (explicit) binaries = binaries.filter((b) => b.path === explicit);
  const { chosen, relation } = resolveVersions({ project, binaries });
  if (!chosen || !chosen.version.startsWith('4.')) {
    throw new Error(['No Godot 4 binary was found.', ...namedSkipSentences(skipped), 'Pass --binary <path> or set GODOT_BIN.'].join(' '));
  }
  const binary = { ...chosen, path: resolve(chosen.path), relation };
  const result = await play(project, { binary, scene: scene.res, plan, timeoutMs: timeout * 1000 });
  if (relation === 'older' || relation === 'newer') result.notes.unshift(`Godot ${chosen.version} is ${relation} than the project target ${project.facts.target.label}. Check again on the target engine.`);
  const { ms, ...details } = result;
  const output = opts.json ? JSON.stringify(documentJson({
    tool: packageVersion(), project, binary, scan: { findings: [], stats: null }, verification: 'unverified',
    timingMs: ms, extra: { playtest: details },
  }), null, 2) : playtestText(result, binary);
  io.out(output + '\n');
  return result.outcome === 'incomplete' ? 2 : result.outcome === 'fail' ? 1 : 0;
}
