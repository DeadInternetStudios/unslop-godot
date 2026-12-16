// The GitHub Action: the one step it runs, what it writes for GitHub to show, and that its exit
// code is the command line's. Nothing here starts GitHub; the step is run in this process with the
// environment variables the runner would give it.

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ANNOTATION_CAP, SUMMARY_ROWS, annotation, countLine, run, summaryMarkdown } from '../action/run.mjs';
import { runCli, ROOT } from './helpers.mjs';

const DEMO = 'examples/slop-arena';
const CLEAN = 'tests/fixtures/clean-project';
const posix = process.platform !== 'win32';

const scratch = [];
const tempDir = (name) => {
  const dir = mkdtempSync(join(tmpdir(), `unslop-godot-action-${name}-`));
  scratch.push(dir);
  return dir;
};
after(() => { for (const dir of scratch) rmSync(dir, { recursive: true, force: true }); });

/** Run the step the way the runner does: a workspace, inputs as environment variables, two files GitHub reads afterwards. */
async function step(inputs, { workspace = ROOT } = {}) {
  const dir = tempDir('step');
  const env = {
    GITHUB_WORKSPACE: workspace,
    GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
    GITHUB_OUTPUT: join(dir, 'output.txt'),
  };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase().replace(/-/g, '_')}`] = v;
  writeFileSync(env.GITHUB_STEP_SUMMARY, '');
  writeFileSync(env.GITHUB_OUTPUT, '');
  const chunks = [];
  const code = await run({ env, write: (s) => chunks.push(s) });
  const lines = chunks.join('').split('\n');
  const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  const outputs = Object.fromEntries(read(env.GITHUB_OUTPUT).split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  return { code, lines, summary: read(env.GITHUB_STEP_SUMMARY), outputs };
}

const commands = (lines, kind) => lines.filter((l) => l.startsWith(`::${kind} `));

test('the demo fails the step, with the counts the scan gives, annotations on real lines, and a summary', async () => {
  const r = await step({ path: DEMO });
  const scan = JSON.parse((await runCli(['scan', join(ROOT, DEMO), '--json', '--fail-on', 'never'])).out);
  assert.equal(r.code, 1);
  assert.deepEqual(r.outputs, {
    errors: String(scan.counts.error),
    warnings: String(scan.counts.warning),
    advisories: String(scan.counts.advisory),
    findings: String(scan.findings.length),
    'exit-code': '1',
  });
  assert.ok(scan.counts.error > ANNOTATION_CAP && scan.counts.warning > ANNOTATION_CAP, 'the demo has more of each than GitHub shows, so the cap is exercised');

  const errors = commands(r.lines, 'error');
  const warnings = commands(r.lines, 'warning');
  assert.equal(errors.length, ANNOTATION_CAP, 'GitHub shows ten errors per step; more would be dropped silently');
  assert.equal(warnings.length, ANNOTATION_CAP);
  for (const line of [...errors, ...warnings]) {
    const m = /^::(?:error|warning) file=([^,]+),line=(\d+),col=(\d+),title=unslop-godot [A-Z]\d{3}::(.+)$/.exec(line);
    assert.ok(m, line);
    const file = join(ROOT, m[1]);
    assert.ok(m[1].startsWith(`${DEMO}/`), `${m[1]} is relative to the workspace, which is what GitHub resolves`);
    assert.ok(existsSync(file), `${m[1]} exists`);
    assert.ok(Number(m[2]) >= 1 && Number(m[2]) <= readFileSync(file, 'utf8').split('\n').length, `${m[1]}:${m[2]} is a line of the file`);
  }
  assert.equal(commands(r.lines, 'notice').length, 2, 'one notice for each kind that was cut off, so nothing is cut off quietly');
  assert.match(r.lines.find((l) => l.startsWith('::notice')), new RegExp(`${scan.counts.error - ANNOTATION_CAP} more errors`));

  assert.ok(r.summary.startsWith(`## unslop-godot: ${scan.counts.error} errors, ${scan.counts.warning} warnings, ${scan.counts.advisory} advisories\n`));
  assert.match(r.summary, /Checked 16 scripts and 21 scenes against Godot 4\.2 \(from project\.godot\)\. The job fails on errors\./);
  const rows = r.summary.split('\n').filter((l) => /^\| (error|warning|advisory) \|/.test(l));
  assert.equal(rows.length, SUMMARY_ROWS);
  assert.ok(rows[0].startsWith('| error |'), 'errors come first');
  assert.match(r.summary, new RegExp(`${scan.findings.length - SUMMARY_ROWS} more are in the job log`));
});

test('the log is the command line\'s own report, between the lines that stop the runner reading commands', async () => {
  const r = await step({ path: DEMO });
  const stop = r.lines.findIndex((l) => l.startsWith('::stop-commands::'));
  assert.equal(stop, 0, 'it comes first, before anything the scan printed');
  const token = r.lines[stop].slice('::stop-commands::'.length);
  assert.match(token, /^[0-9a-f]{32}$/);
  const resume = r.lines.indexOf(`::${token}::`);
  assert.ok(resume > stop + 5);
  assert.match(r.lines[1], /^Checking against Godot 4\.2 \(from project\.godot\)\.$/);
  assert.ok(r.lines.slice(stop, resume).some((l) => /^ {2}15:1 {4}error {3}P003 /.test(l)), 'the report is the one the command line prints');
  assert.deepEqual(r.lines.slice(resume + 1).filter((l) => l.startsWith('::') && !/^::(error|warning|notice) /.test(l)), [], 'after it, only annotations');
  const other = await step({ path: DEMO });
  assert.notEqual(other.lines[0], r.lines[0], 'the token is new every time, so a file cannot guess it');
});

test('a file name that looks like a workflow command cannot issue one', { skip: !posix }, async () => {
  const dir = tempDir('hostile');
  const project = join(dir, 'game');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, 'project.godot'), 'config_version=5\n\n[application]\nconfig/name="x"\nconfig/features=PackedStringArray("4.3")\n');
  const name = '::error::pwned,file=x.gd';
  writeFileSync(join(project, name), 'extends Node\n\nfunc _ready():\n\tyield(get_tree().create_timer(1.0), "timeout")\n');
  const r = await step({ path: 'game' }, { workspace: dir });
  assert.equal(r.code, 1);
  const stop = r.lines.findIndex((l) => l.startsWith('::stop-commands::'));
  const token = r.lines[stop].slice('::stop-commands::'.length);
  const resume = r.lines.indexOf(`::${token}::`);
  const inside = r.lines.slice(stop + 1, resume);
  assert.ok(inside.some((l) => l.startsWith('::error::pwned')), 'the name is printed as text inside the stopped region');
  const outside = [...r.lines.slice(0, stop), ...r.lines.slice(resume + 1)].filter((l) => l.startsWith('::'));
  assert.ok(outside.length > 0 && outside.every((l) => /^::(error|warning|notice) (file=|title=)/.test(l)), outside.join('\n'));
  assert.ok(outside.every((l) => !l.includes('pwned,file') && !l.includes('::error::pwned')), 'the name is escaped in the annotation');
  assert.ok(outside.some((l) => l.includes('file=game/%3A%3Aerror%3A%3Apwned%2Cfile=x.gd')), outside.join('\n'));
});

test('a project with nothing wrong passes, with no annotations and a summary that says so', async () => {
  const r = await step({ path: CLEAN });
  assert.equal(r.code, 0);
  assert.deepEqual(r.lines.filter((l) => /^::(error|warning|notice) /.test(l)), []);
  assert.match(r.summary, /^## unslop-godot: no findings\n/);
  assert.match(r.summary, /Checked 2 scripts and 1 scene against Godot 4\.2/);
  assert.match(r.summary, /Nothing to report\./);
  assert.deepEqual(r.outputs, { errors: '0', warnings: '0', advisories: '0', findings: '0', 'exit-code': '0' });
});

test('the step exits with the code the command line gives for the same project and level', async () => {
  const cases = [
    [DEMO, undefined, undefined], [DEMO, 'error', undefined], [DEMO, 'warning', undefined], [DEMO, 'advisory', undefined], [DEMO, 'never', undefined],
    [DEMO, 'error', 'D001'], [DEMO, 'warning', 'D001'], [DEMO, 'advisory', 'D001'],
    [DEMO, 'error', 'S003'], [DEMO, 'warning', 'S003'], [DEMO, 'advisory', 'S003'],
    [CLEAN, 'error', undefined], [CLEAN, 'advisory', undefined],
  ];
  const seen = new Set();
  for (const [path, failOn, only] of cases) {
    const argv = ['scan', join(ROOT, path), '--fail-on', failOn ?? 'error', ...(only ? ['--only', only] : [])];
    const cli = await runCli(argv);
    const r = await step({ path, ...(failOn ? { 'fail-on': failOn } : {}), ...(only ? { only } : {}) });
    assert.equal(r.code, cli.code, `${path} fail-on ${failOn ?? '(default)'} only ${only ?? '(all)'}`);
    seen.add(r.code);
  }
  assert.deepEqual([...seen].sort(), [0, 1], 'both outcomes are covered');
});

test('only the rules asked for run, and a godot version can be named', async () => {
  const r = await step({ path: DEMO, only: 'S003', 'fail-on': 'never' });
  assert.deepEqual(r.outputs, { errors: '0', warnings: '0', advisories: '1', findings: '1', 'exit-code': '1' });
  assert.deepEqual(commands(r.lines, 'error'), []);
  const all = await step({ path: DEMO, 'fail-on': 'never' });
  const skipped = await step({ path: DEMO, skip: 'S003', 'fail-on': 'never' });
  assert.equal(Number(skipped.outputs.findings), Number(all.outputs.findings) - 1, 'skip takes a rule out');
  assert.equal(Number(skipped.outputs.advisories), Number(all.outputs.advisories) - 1);
  const confident = await step({ path: DEMO, 'min-confidence': 'high', 'fail-on': 'never' });
  assert.equal(Number(confident.outputs.findings), Number(all.outputs.findings) - 15, 'min-confidence high hides the 15 findings of the demo that are less sure than that');
  const newer = await step({ path: DEMO, godot: '4.7', 'fail-on': 'never' });
  assert.match(newer.summary, /against Godot 4\.7\./);
  assert.doesNotMatch(newer.summary, /\(from project\.godot\)/);
});

test('a fail-on value that is not a level is refused before anything is scanned', async () => {
  const r = await step({ path: DEMO, 'fail-on': 'sometimes' });
  assert.equal(r.code, 2);
  assert.equal(r.lines.filter(Boolean).length, 1);
  assert.match(r.lines[0], /^::error title=unslop-godot::fail-on is "sometimes"; it has to be one of error, warning, advisory, never$/);
  assert.equal(r.summary, '');
});

test('a rule ID that matches no rule fails the step with the reason, not with a clean scan', async () => {
  const r = await step({ path: DEMO, only: 'V9999' });
  assert.equal(r.code, 2);
  assert.match(r.lines.join('\n'), /^::error title=unslop-godot::the scan of .* did not give a report \(exit code 2\): --only V9999: no rule has that ID\./m);
  assert.equal(r.summary, '');
});

test('a path with no project in it gives exit 2 and one error that says why', async () => {
  const r = await step({ path: 'no/such/folder' });
  assert.equal(r.code, 2);
  const missing = join(ROOT, 'no', 'such', 'folder');
  assert.deepEqual(commands(r.lines, 'error'), [
    `::error title=unslop-godot::the scan of no/such/folder did not give a report (exit code 2): ${missing} is not a file or folder.`,
  ], 'the error carries the reason the command gave');
  assert.deepEqual(r.outputs, { 'exit-code': '2' });
});

test('the summary escapes what would break a table and cuts a long list', () => {
  const finding = (n, severity = 'error') => ({ severity, rule: 'T001', path: `s/${n}.gd`, line: n, col: 1, message: `a | b\nand\tmore ${'x'.repeat(300)}`, fix: { tier: 'auto' } });
  const doc = { target: { godot: '4.3', source: 'flag' }, stats: { files: 1, scenes: 0 }, counts: { error: 1, warning: 0, advisory: 0 }, findings: [finding(1)] };
  const md = summaryMarkdown(doc);
  const row = md.split('\n').find((l) => l.startsWith('| error |'));
  assert.ok(row.includes('a \\| b and more'), 'the bar is escaped and the line break and tab become a space');
  assert.ok(row.includes('…'), 'a long message is cut');
  assert.ok(!md.includes('(from project.godot)'), 'only a version read from project.godot says so');
  assert.match(md, /Checked 1 script and 0 scenes against Godot 4\.3\./);

  const many = { ...doc, counts: { error: SUMMARY_ROWS + 5, warning: 0, advisory: 0 }, findings: Array.from({ length: SUMMARY_ROWS + 5 }, (_, i) => finding(i + 1)) };
  assert.match(summaryMarkdown(many), /\n5 more are in the job log\.\n/);
  assert.doesNotMatch(summaryMarkdown(doc), /more are in the job log/);
  assert.match(summaryMarkdown(doc, { failOn: 'never' }), /The job does not fail on findings\./);
  assert.match(summaryMarkdown(doc, { failOn: 'warning' }), /The job fails on warnings and errors\./);
  assert.match(summaryMarkdown(doc, { failOn: 'advisory' }), /The job fails on any finding\./);
});

test('counts read as a sentence', () => {
  assert.equal(countLine({ error: 1, warning: 0, advisory: 0 }), '1 error');
  assert.equal(countLine({ error: 2, warning: 1, advisory: 1 }), '2 errors, 1 warning, 1 advisory');
  assert.equal(countLine({ error: 0, warning: 0, advisory: 3 }), '3 advisories');
  assert.equal(countLine({ error: 0, warning: 0, advisory: 0 }), 'no findings');
});

test('an annotation escapes what ends a workflow command, and leaves the file out when it is not in the workspace', () => {
  const f = { rule: 'R001', path: 'a,b:c.gd', line: 7, col: 3, message: '100%\r\nnext: line' };
  assert.equal(annotation('error', f, { project: '/w/game', workspace: '/w' }),
    '::error file=game/a%2Cb%3Ac.gd,line=7,col=3,title=unslop-godot R001::100%25%0D%0Anext: line\n');
  assert.equal(annotation('warning', f, { project: '/elsewhere', workspace: '/w' }), '::warning title=unslop-godot R001::100%25%0D%0Anext: line\n');
  assert.equal(annotation('warning', { ...f, path: '.' }, { project: '/w', workspace: '/w' }).includes('file='), false, 'the workspace itself is not a file');
});

// ---- action.yml ---------------------------------------------------------------------------------

const ACTION = readFileSync(join(ROOT, 'action.yml'), 'utf8');

test('action.yml maps every input the script reads, and each input has a description', () => {
  const read = new Set([...readFileSync(join(ROOT, 'action', 'run.mjs'), 'utf8').matchAll(/\bINPUT_[A-Z_]+/g)].map((m) => m[0]));
  const mapped = new Set([...ACTION.matchAll(/^\s+(INPUT_[A-Z_]+): \$\{\{ inputs\.([a-z-]+) \}\}$/gm)].map((m) => m[1]));
  assert.deepEqual([...mapped].sort(), [...read].sort(), 'the step passes exactly the variables the script reads');
  for (const m of ACTION.matchAll(/^\s+(INPUT_[A-Z_]+): \$\{\{ inputs\.([a-z-]+) \}\}$/gm)) {
    assert.equal(m[1], `INPUT_${m[2].toUpperCase().replace(/-/g, '_')}`, `${m[2]} goes to ${m[1]}`);
    assert.match(ACTION, new RegExp(`^  ${m[2]}:\\n    description: `, 'm'), `${m[2]} is declared with a description`);
  }
});

test('action.yml is a composite action with one step that runs the script and depends on nothing else', () => {
  assert.match(ACTION, /^runs:\n {2}using: composite\n/m);
  assert.deepEqual([...ACTION.matchAll(/^\s+run: (.+)$/gm)].map((m) => m[1]), ['node "$GITHUB_ACTION_PATH/action/run.mjs"']);
  assert.ok(existsSync(join(ROOT, 'action', 'run.mjs')));
  assert.doesNotMatch(ACTION, /^\s+uses:/m, 'no other action is pulled in');
  assert.match(ACTION, /^ {6}shell: bash$/m);
});

test('the outputs action.yml declares are the ones the script writes', async () => {
  const declared = [...ACTION.matchAll(/^ {2}([a-z-]+):\n {4}description: .*\n {4}value: \$\{\{ steps\.scan\.outputs\.([a-z-]+) \}\}$/gm)];
  assert.ok(declared.length >= 5);
  for (const [, name, from] of declared) assert.equal(name, from, `${name} comes from the step output of the same name`);
  const written = Object.keys((await step({ path: CLEAN })).outputs).sort();
  assert.deepEqual(declared.map((m) => m[1]).sort(), written);
});

test('the step writes nothing into the checkout, and puts the process environment back as it was', async () => {
  const workspace = tempDir('checkout');
  cpSync(join(ROOT, CLEAN), join(workspace, 'game'), { recursive: true });
  cpSync(join(ROOT, CLEAN), join(workspace, 'control'), { recursive: true });
  const before = process.env.UNSLOP_NO_STATE;
  delete process.env.UNSLOP_NO_STATE;
  try {
    await runCli(['scan', join(workspace, 'control'), '--fail-on', 'never']);
    assert.ok(existsSync(join(workspace, 'control', '.unslop', 'state.json')), 'the same scan on the command line does leave its session file');

    const r = await step({ path: 'game' }, { workspace });
    assert.equal(r.code, 0);
    assert.equal(existsSync(join(workspace, 'game', '.unslop')), false);
    assert.equal(process.env.UNSLOP_NO_STATE, undefined);

    process.env.UNSLOP_NO_STATE = 'keep';
    await step({ path: 'game' }, { workspace });
    assert.equal(process.env.UNSLOP_NO_STATE, 'keep');
  } finally {
    if (before === undefined) delete process.env.UNSLOP_NO_STATE;
    else process.env.UNSLOP_NO_STATE = before;
  }
});
