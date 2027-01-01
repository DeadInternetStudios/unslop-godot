// Play a bounded plan on a private copy. The driver exchanges data in the
// sandbox's parent directory, so ordinary game output cannot impersonate it.
import { constants, copyFileSync, existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, runGodot, plain } from './oracle.mjs';
import { engineErrors } from './probe-compare.mjs';

const DRIVER = new URL('../../probe/unslop_playtest.gd', import.meta.url);

function interrupted(run, phase, seconds) {
  if (run.timedOut) return `Godot timed out during ${phase} after ${seconds} seconds. Raise --timeout to allow longer.`;
  if (run.crashed) return `Godot crashed during ${phase}.`;
  if (run.refused) return String(run.out);
  if (run.code !== 0) return `Godot exited with code ${run.code} during ${phase}.`;
  return null;
}

function readResult(file, plan) {
  if (!existsSync(file)) return null;
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 2_000_000) return null;
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
  const { steps, screen } = data ?? {};
  if (!Array.isArray(steps) || steps.length > plan.length || !Array.isArray(screen?.controls)
    || typeof screen.scene !== 'string' || typeof screen.paused !== 'boolean'
    || !Number.isInteger(screen.omitted) || screen.omitted < 0 || screen.controls.length > 24
    || screen.controls.some((c) => typeof c?.text !== 'string' || typeof c.path !== 'string' || typeof c.type !== 'string' || typeof c.disabled !== 'boolean')) return null;
  if (steps.some((s, i) => s?.step !== `${plan[i].verb} ${plan[i].value}` || typeof s.detail !== 'string'
    || typeof s.ok !== 'boolean' || !Number.isInteger(s.frame) || (!s.ok && i !== steps.length - 1))) return null;
  // A failure legitimately stops a plan early. A missing success is never a pass.
  if (steps.length !== plan.length && steps.at(-1)?.ok !== false) return null;
  const controls = screen.controls.map(({ text, path, type, disabled }) => ({ text, path, type, disabled }));
  return {
    steps: steps.map(({ step, ok, frame, detail }) => ({ step, ok, frame, detail })),
    screen: { scene: screen.scene, paused: screen.paused, omitted: screen.omitted, controls },
  };
}

export async function playtestProject(project, { binary, scene, plan, timeoutMs = 60_000, run = runGodot }) {
  const started = Date.now();
  const result = {
    outcome: 'incomplete', scene, requested: plan.length, steps: [], screen: null,
    engine_errors: [], notes: [], timed_out: false, crashed: false,
  };
  const sandbox = makeSandbox(project.root);
  try {
    const base = ['--path', sandbox.root];
    const invoke = async (phase, args, env = {}) => {
      const r = await run(binary.path, [...base, ...args], { cwd: sandbox.root, timeoutMs, env });
      const stop = interrupted(r, phase, timeoutMs / 1000);
      result.timed_out = r.timedOut;
      result.crashed = r.crashed;
      for (const e of engineErrors(String(r.out))) {
        // The engine may report resource cleanup at shutdown even for an empty scene.
        if (!e.file && /^(?:\d+ )?(?:resources? still in use at exit|RID allocations? .*leaked at exit)/i.test(e.message)) continue;
        if (!result.engine_errors.some((other) => other.message === e.message && other.at === e.at)) result.engine_errors.push(e);
      }
      if (stop) {
        result.notes.push(stop);
        const tail = plain(String(r.out)).trim().slice(-400);
        if (!result.engine_errors.length && tail && !r.refused) result.notes.push(tail);
        return null;
      }
      return r;
    };
    if (!await invoke('import', ['--import'])) return result;
    const input = join(sandbox.dir, 'steps.json');
    const output = join(sandbox.dir, 'result.json');
    writeFileSync(input, JSON.stringify(plan), { flag: 'wx' });
    // Avoid overwriting any of the game's scripts, even on the temporary copy.
    const name = 'unslop_playtest_driver.gd';
    copyFileSync(DRIVER, join(sandbox.root, name), constants.COPYFILE_EXCL);
    const disabled = project.config.setting('application', 'config/disable_project_settings_override') === 'true';
    const cfg = join(sandbox.root, disabled ? 'project.godot' : 'override.cfg');
    const prior = existsSync(cfg) ? readFileSync(cfg, 'utf8') : '';
    if (project.config.autoloads.has('UnslopPlaytest') || /^\s*UnslopPlaytest\s*=/m.test(prior)) {
      throw new Error('The project already has an UnslopPlaytest autoload. Choose a different name for it before testing.');
    }
    writeFileSync(cfg, `${prior}\n[autoload]\nUnslopPlaytest="*res://${name}"\n`);
    const args = ['--fixed-fps', '60', '--quit-after', String(600 + plan.length * 620), scene];
    const played = await invoke('play', args, { UNSLOP_STEPS: input, UNSLOP_RESULT: output });
    if (!played) return result;
    const data = readResult(output, plan);
    if (!data) {
      result.notes.push('Godot stopped before the playtest finished. Check for an early quit or a scene that failed to load.');
      const tail = plain(String(played.out)).trim().slice(-400);
      if (!result.engine_errors.length && tail) result.notes.push(tail);
      return result;
    }
    Object.assign(result, data);
    result.outcome = result.engine_errors.length || data.steps.some((s) => !s.ok) ? 'fail' : plan.length ? 'pass' : 'inspect';
    return result;
  } finally {
    sandbox.cleanup();
    result.ms = Date.now() - started;
  }
}
