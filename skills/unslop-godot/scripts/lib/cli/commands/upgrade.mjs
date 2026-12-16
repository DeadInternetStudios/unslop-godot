import { compareProject } from '../../engine/upgrade.mjs';
import { countsOf, SCHEMA_VERSION } from '../../schema.mjs';
import { placesOf } from '../../unreadable.mjs';
import { printable } from '../../util/printable.mjs';
import { parseArgs } from '../args.mjs';
import { packageVersion } from '../context.mjs';
import { CONFIDENCE_WORD, pluralize } from '../format.mjs';
import { io } from '../io.mjs';
import { SPECS } from '../specs.mjs';

const levels = ['error', 'warning', 'advisory', 'never'];
const describe = (v) => v.godot === v.facts ? v.godot : `${v.godot} (${v.facts} facts)`;

function render(doc) {
  const { from, to, stats, engine } = doc;
  const out = [
    `Godot ${describe(from)} → ${describe(to)}   ·   ${doc.project}`,
    `Static comparison of ${pluralize(stats.files, 'script')}, ${pluralize(stats.scenes, 'scene or resource', 'scenes or resources')} and ${pluralize(stats.shaders, 'shader')}. No project files changed.`,
  ];
  const section = (title, diff, recipes) => {
    const { introduced, existing, no_longer_reported: gone } = diff;
    const c = countsOf(introduced);
    const kinds = [c.error && pluralize(c.error, 'error'), c.warning && pluralize(c.warning, 'warning'), c.advisory && pluralize(c.advisory, 'advisory', 'advisories')].filter(Boolean);
    const prior = countsOf(existing).error;
    out.push('', title, `${introduced.length} new${kinds.length ? ' (' + kinds.join(', ') + ')' : ''}   ·   ${existing.length} existing${prior ? ' (' + pluralize(prior, 'error') + ')' : ''}   ·   ${gone.length} no longer reported`);
    const show = (rows, prefix) => {
      for (const f of rows.slice(0, 20)) {
        const where = [f.path, f.line, f.col].filter((x) => x != null).join(':');
        const confidence = CONFIDENCE_WORD[f.confidence] ? ` (${CONFIDENCE_WORD[f.confidence]})` : '';
        out.push(`  ${prefix} ${where}  ${f.severity}${confidence}${f.rule ? ' ' + f.rule : ''}  ${f.message}`);
        if (prefix === '+' && recipes && f.fix?.recipe) out.push(`      ${f.fix.recipe}`);
      }
      if (rows.length > 20) out.push(`  …and ${rows.length - 20} more. --json lists all.`);
    };
    show([...introduced].sort((a, b) => levels.indexOf(a.severity) - levels.indexOf(b.severity)), '+');
    if (gone.length) {
      out.push(`Only reported on ${from.godot}`);
      show(gone, '-');
    }
  };
  section('Static findings', doc.static, true);
  if (engine) {
    section(`Engine messages on separate copies (${engine.from.version} → ${engine.to.version}, ${pluralize(engine.to.checked, 'file')} checked on each)`, engine, false);
    for (const run of [engine.from, engine.to]) {
      if (run.unloaded.length) out.push(`Godot ${run.version} could not load ${pluralize(run.unloaded.length, 'file')}. First failure in ${run.unloaded[0]}.`);
      if (run.suppressed.length) out.push(`Godot ${run.version} set aside ${pluralize(run.suppressed.length, 'message')}. ${run.suppressed[0].reason}. See --json for details.`);
    }
    if (engine.ignored_dirs.length) out.push(`Copies skip .gdignore folders except for literal file references. Check dynamic dependencies in ${engine.ignored_dirs[0]}.`);
    out.push('These checks load resources without playing scenes.');
    if (engine.introduced.length || engine.no_longer_reported.length) out.push('Engine messages are compared verbatim. Wording can change, and a message may also appear in the scan.');
  } else out.push('', 'No engine ran. Use --engine to compare loads with both stable builds.');
  if (stats.unreadable.length) out.push(`Incomplete scan. Could not fully parse ${placesOf(stats.unreadable)}.`);
  if (stats.csharp || stats.gdextension) out.push(`Outside static coverage: ${stats.csharp} C# files, ${stats.gdextension} GDExtensions.`);
  if (stats.symlinks.length) out.push(`Skipped external links: ${stats.symlinks.join(', ')}.`);
  if (stats.config) out.push(`.unslop.toml applies on both sides (${stats.excluded} files excluded).`);
  if (doc.static.existing.length || engine?.existing.length) out.push('Use --json for existing findings. They do not count as new problems.');
  return printable(out.join('\n'));
}

export async function upgrade(argv) {
  const { opts, _: paths } = parseArgs(argv, SPECS.upgrade);
  if (paths.length && opts.project) throw new Error('Name one project folder, either as a path or with --project.');
  const threshold = opts.fail_on ?? 'error';
  if (!levels.includes(threshold)) throw new Error('--fail-on takes error, warning, advisory or never.');
  if (opts.engine !== undefined && opts.engine !== true) throw new Error('Use --engine without a value to run both engines, or omit it.');
  const result = await compareProject(paths[0] ?? opts.project ?? process.cwd(), opts);
  const doc = { tool: 'unslop-godot', version: packageVersion(), schema: SCHEMA_VERSION, ...result };
  io.out((opts.json ? JSON.stringify(doc, null, 2) : render(doc)) + '\n');
  if (doc.stats.unreadable.length) return 1;
  const fails = (f) => levels.indexOf(f.severity) <= levels.indexOf(threshold);
  return threshold !== 'never' && (doc.static.introduced.some(fails) || doc.engine?.introduced.some(fails)) ? 1 : 0;
}
