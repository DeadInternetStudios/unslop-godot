// The rules the design documents name, and what the tool does about each one: shipped, covered by
// another rule, planned, left to the engine, a matter for the review checklist, or background.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, SKILL, lib, runCli } from './helpers.mjs';

await lib('rules/index.mjs');
const { allRules } = await lib('rules/registry.mjs');
const { loadRuleIndex, pageFor, ruleCounts, ruleList, STATUSES, statusOf } = await lib('rule-index.mjs');
const { buildIndex, parseKnowledgeBase, parseSpec } = await import(`${ROOT}/tools/build-rule-index.mjs`);
const { buildChecklist, CHECKLIST_PATH } = await import(`${ROOT}/tools/build-catalog.mjs`);

const index = loadRuleIndex();
const KINDS = new Set(['pattern', 'facts', 'scene', 'project', 'engine', 'probe', 'judgment']);
const OWN = ['A007', 'P005', 'U011', 'V013', 'V014', 'V015', 'V016', 'V017', 'X011', 'X012', 'X013', 'X014', 'X015']; // shipped rules the documents do not name (U011: SpinBox format strings, V014-V017: Godot 4.8 migration hazards, P005: a project.godot that Godot cannot read; the X011-X015: what a store's review guide asks a build to do)

test('the index lists each rule once, in order, with values that mean something', () => {
  const ids = index.rules.map((r) => r.id);
  assert.ok(ids.length > 250, `${ids.length} rules`);
  assert.deepEqual(ids, [...ids].sort(), 'sorted');
  assert.equal(new Set(ids).size, ids.length, 'no ID twice');
  for (const r of index.rules) {
    assert.match(r.id, /^[A-Z]\d{3}$/);
    assert.ok(r.title && r.title.length <= 90, `${r.id}: title "${r.title}"`);
    assert.ok([null, 'error', 'warning', 'advisory'].includes(r.severity), `${r.id} severity ${r.severity}`);
    assert.ok([null, 'auto', 'review', 'manual', 'none'].includes(r.tier), `${r.id} tier ${r.tier}`);
    for (const kind of r.detect) assert.ok(KINDS.has(kind), `${r.id}: ${kind}`);
    if (r.sameAs) assert.ok(ids.includes(r.sameAs), `${r.id} is the same as ${r.sameAs}, which is not a rule`);
  }
});

test('every shipped rule is in the index, unless it is one of ours', () => {
  const ids = new Set(index.rules.map((r) => r.id));
  const missing = allRules().map((r) => r.id).filter((id) => !ids.has(id));
  assert.deepEqual(missing, OWN, 'a new rule that the documents do not name goes in OWN with a reason; one they name needs its ID');
});

test('a rule that ships stops being a gap: its status follows the registry', () => {
  const shipped = new Set(['D004', 'S001']);
  const entry = (extra) => ({ id: 'X001', title: 'x', detect: ['pattern'], ...extra });
  assert.equal(statusOf(entry({ id: 'D004' }), shipped), 'shipped');
  assert.equal(statusOf(entry({ sameAs: 'D004' }), shipped), 'covered');
  assert.equal(statusOf(entry({ sameAs: 'D999' }), shipped), 'planned', 'the other rule is not there, so it is its own gap');
  assert.equal(statusOf(entry({ detect: ['pattern', 'judgment'] }), shipped), 'planned');
  assert.equal(statusOf(entry({ detect: ['facts'] }), shipped), 'planned');
  assert.equal(statusOf(entry({ detect: ['scene'] }), shipped), 'planned');
  assert.equal(statusOf(entry({ detect: ['project'] }), shipped), 'planned');
  assert.equal(statusOf(entry({ detect: ['engine'] }), shipped), 'engine');
  assert.equal(statusOf(entry({ detect: ['engine', 'judgment'] }), shipped), 'engine');
  assert.equal(statusOf(entry({ detect: ['judgment'] }), shipped), 'checklist');
  assert.equal(statusOf(entry({ detect: [] }), shipped), 'reference');
});

test('the list takes severity, tier and title from the rule that ships, and adds the ones that the documents leave out', () => {
  const rule = { id: 'Q001', family: 'Q', title: 'Our own', severity: 'warning', tier: 'manual', confidence: 'high' };
  const doc = { rules: [{ id: 'D004', title: 'doc title', severity: 'error', tier: 'auto', detect: ['pattern'] }, { id: 'D005', title: 'later', severity: 'advisory', tier: 'review', detect: ['pattern'] }] };
  const list = ruleList({ rules: [{ ...rule, id: 'D004', family: 'D' }, rule], index: doc });
  assert.deepEqual(list.map((r) => [r.id, r.status]), [['D004', 'shipped'], ['D005', 'planned'], ['Q001', 'shipped']]);
  const d004 = list.find((r) => r.id === 'D004');
  assert.deepEqual([d004.title, d004.severity, d004.tier, d004.confidence], ['Our own', 'warning', 'manual', 'high']);
  assert.deepEqual([list[1].severity, list[1].tier, list[1].confidence], ['advisory', 'review', null]);
});

test('the counts add up, and the shipped ones are the rules that scan', () => {
  const counts = ruleCounts(ruleList());
  assert.equal(counts.shipped, allRules().length);
  assert.equal(STATUSES.reduce((sum, s) => sum + counts[s], 0), counts.total);
  for (const s of STATUSES) assert.ok(counts[s] > 0, `no rule is ${s}`);
  assert.equal(Object.values(counts.shipped_by.severity).reduce((a, b) => a + b, 0), counts.shipped);
  assert.equal(Object.values(counts.shipped_by.family).reduce((a, b) => a + b, 0), counts.shipped);
});

test('every rule that nothing scans for points to a page that exists', () => {
  for (const r of ruleList()) {
    const page = pageFor(r.id);
    assert.ok(page, `${r.id} has no page`);
    assert.ok(existsSync(join(SKILL, 'references', page)), `${r.id}: references/${page}`);
  }
});

test('each family reads in the page for its area, and the numbers that split a family fall where the pages do', () => {
  const pages = {
    V001: 'godot3-to-4.md', A002: 'domains/gdscript-traps.md', T020: 'domains/gdscript-traps.md', B001: 'domains/architecture.md', S005: 'domains/architecture.md',
    C001: 'domains/math-coordinates.md', D009: 'domains/physics-movement.md', Y003: 'domains/physics-movement.md', F003: 'domains/scene-lifecycle.md', L004: 'domains/scene-lifecycle.md',
    G010: 'domains/graphics.md', G011: 'domains/animation.md', G015: 'domains/animation.md', G016: 'domains/audio.md', H002: 'domains/graphics.md',
    I005: 'domains/input.md', J002: 'domains/threads-async.md', K006: 'domains/resources-data.md', K007: 'domains/saving-files.md', M003: 'domains/multiplayer.md',
    N003: 'domains/navigation.md', O010: 'domains/performance.md', P001: 'domains/architecture.md', P002: 'domains/physics-movement.md', P003: 'domains/scene-lifecycle.md',
    P004: 'domains/graphics.md', R001: 'domains/physics-movement.md', R006: 'domains/physics-movement.md', R002: 'domains/input.md', R004: 'domains/signals.md',
    R016: 'domains/signals.md', R008: 'domains/animation.md', R010: 'domains/scene-lifecycle.md', U007: 'domains/ui.md', W002: 'domains/tool-editor.md', X001: 'domains/export-platforms.md',
  };
  for (const [id, page] of Object.entries(pages)) assert.equal(pageFor(id), page, id);
  assert.equal(pageFor('Q001'), null, 'a family nobody wrote a page for');
});

test('rules --json says how many rules are in each status and describes every rule', async () => {
  const doc = JSON.parse((await runCli(['rules', '--json'])).out);
  assert.equal(doc.counts.shipped, allRules().length);
  assert.equal(doc.rules.length, doc.counts.total);
  assert.deepEqual(Object.keys(doc.statuses), STATUSES);
  for (const r of doc.rules) {
    assert.ok(STATUSES.includes(r.status));
    if (r.status === 'shipped') assert.ok(r.summary && r.confidence, `${r.id} needs its summary and confidence`);
    else assert.ok(r.page, `${r.id} needs a page to read`);
  }
});

test('rules lists what scans, says how much more is written down, and --all, --status and --family widen or narrow it', async () => {
  const plain = (await runCli(['rules'])).out;
  const lines = plain.trim().split('\n');
  assert.equal(lines[0], 'rule  severity fix    what it finds', 'the columns have names: severity is how bad a finding is, fix is what the tool does about it');
  assert.ok(lines[1].startsWith('A001'), lines[1]);
  assert.ok(plain.replace(/\s+/g, ' ').includes('fix is what the tool does about a finding: auto is safe to apply on its own, review changes what the code does so read it first, manual is yours to decide, none is a note with no fix.'), 'and the list says what each fix word means');
  assert.match(plain, new RegExp(`${allRules().length} rules scan your code\\. \\d+ more are written down and do not scan yet: `));
  assert.ok(!/^K003/m.test(plain), 'a rule that does not scan is not in the plain list');
  const all = (await runCli(['rules', '--all'])).out;
  assert.match(all, /^rule +status +severity +fix +what it finds$/m);
  assert.match(all, /^K003 +checklist +- +review +Dictionary-typed "structs"$/m);
  assert.match(all, /^A001 +shipped +error +review /m);
  const [, ...checklist] = (await runCli(['rules', '--status', 'checklist', '--family', 'k,y'])).out.trim().split('\n\n')[0].split('\n');
  assert.ok(checklist.length >= 5 && checklist.every((l) => /^[KY]\d{3} +checklist /.test(l)), checklist.join('\n'));
  await assert.rejects(runCli(['rules', '--status', 'later']), /--status takes shipped, covered, planned, engine, checklist or reference, not "later"\./);
  assert.match((await runCli(['rules', '--family', 'Z'])).out, /No rule matches that\./);
});

test('explain says what a rule that nothing scans for is, and where to read about it', async () => {
  const text = (await runCli(['explain', 'K003'])).out;
  assert.match(text, /^K003  Dictionary-typed "structs"\n/);
  assert.match(text, /No rule scans for this: it takes judgment/);
  assert.match(text, /Read references\/domains\/resources-data\.md for what to look for\./);
  const covered = (await runCli(['explain', 'K002'])).out;
  assert.match(covered, /Not a rule of its own: S001 reports the same mistake/);
  const json = JSON.parse((await runCli(['explain', 'T005', '--json'])).out);
  assert.deepEqual([json.status, json.detect, json.page], ['engine', ['engine'], 'references/domains/gdscript-traps.md']);
  const shipped = JSON.parse((await runCli(['explain', 'T001', '--json'])).out);
  assert.equal(shipped.status, 'shipped');
  const mixed = JSON.parse((await runCli(['explain', 'T001', 'K003', '--json'])).out);
  assert.deepEqual(mixed.map((r) => r.status), ['shipped', 'checklist']);
  await assert.rejects(runCli(['explain', 'K0033']).then((r) => { if (r.code) throw new Error(r.err); }), /no rule called K0033\. Did you mean K003/);
});

test('the catalog and the review checklist list what nothing scans for, and are what a fresh build writes', () => {
  const catalog = readFileSync(join(SKILL, 'references', 'slop-catalog.md'), 'utf8');
  const counts = ruleCounts(ruleList());
  const named = index.rules.length;
  assert.match(catalog, new RegExp(`## Rules nothing scans for\\n\\nThe design documents name ${named} rules, and this tool has ${counts.total - named} of its own\\. ${counts.shipped} of the ${counts.total} have a rule above\\.`));
  assert.match(catalog, /^\| K003 \| Dictionary-typed "structs" \| judgment \| - \| review \| \[resources-data\.md\]\(domains\/resources-data\.md\) \|$/m);
  assert.match(catalog, /^\| K002 \| Data stored in Nodes instead of Resources \| .* \| \[S001\]\(#s001\) \|$/m);
  const checklist = readFileSync(CHECKLIST_PATH, 'utf8');
  assert.equal(checklist, buildChecklist(checklist), 'run: node tools/build-catalog.mjs');
  assert.match(checklist, /- `references\/domains\/resources-data\.md`\n  - K003 Dictionary-typed "structs"/);
  assert.ok(checklist.split('\n').length < 150, 'the checklist stays short enough to read');
});

test('the build tool reads the spec and the knowledge base the way their formats say', () => {
  const spec = [
    '## 15. The slop catalog (every rule)',
    '| ID | Rule | Versions | Detect | Sev | Tier | Fix |',
    '|---|---|---|---|---|---|---|',
    '| V001 | Godot 3 class `a|b` name | target ≥4.0 | rename (`class_renames`) | E | auto (high) | x |',
    '| V010 | API newer than the target | all | facts | E | review | y |',
    '| ID | Smell | Signal | Suggestion |',
    '|---|---|---|---|',
    '| S001 | Everything is a Node | `extends Node` | z |',
    '| ID | Rule | Sev | Tier | Fix |',
    '|---|---|---|---|---|',
    '| F003 | Files moved from the shell | E | manual | undo |',
    '## 16. Semantic review',
  ].join('\n');
  const rows = parseSpec(spec);
  const v001 = rows.find((r) => r.id === 'V001');
  assert.deepEqual([v001.title, v001.severity, v001.tier, v001.detect, v001.versions], ['Godot 3 class `a|b` name', 'error', 'auto', ['facts'], 'target ≥4.0'], 'a pipe in backticks stays in its cell');
  assert.deepEqual(rows.find((r) => r.id === 'S001'), { id: 'S001', title: 'Everything is a Node', severity: 'advisory', tier: 'none', detect: ['judgment'], versions: null, source: 'spec' });
  assert.deepEqual(rows.find((r) => r.id === 'F003').detect, ['project'], 'a table without a Detect column says it elsewhere');
  const kb = [
    '### T014 · `assert()` with side effects',
    '**E (in exports) · review · all · pattern**',
    'Why.',
    '### G003 · Z-order confusion',
    'Text without a line of ratings.',
    '## Part 23. Rule index',
    '| ID | Title | Sev | Tier | Detect |',
    '|---|---|---|---|---|',
    '| G001–G021 | Graphics | E/W/A | auto/review/manual | facts/pattern/scene |',
    '| O001–O034 | Performance | A (W when pathological) | review | pattern + measurement guidance |',
    '## Part 24. Sources',
  ].join('\n');
  const parsed = parseKnowledgeBase(kb);
  assert.deepEqual(parsed.rules.map((r) => [r.id, r.severity, r.tier, r.detect]), [['T014', 'error', 'review', ['pattern']], ['G003', null, null, []]]);
  assert.deepEqual(parsed.defaults.map((d) => [d.family, d.from, d.to, d.severity, d.tier, d.detect]), [['G', 1, 21, null, null, ['facts', 'pattern', 'scene']], ['O', 1, 34, 'advisory', 'review', ['pattern']]]);
  const merged = buildIndex(spec, kb).rules.find((r) => r.id === 'G003');
  assert.deepEqual([merged.severity, merged.tier, merged.detect], [null, null, ['facts', 'pattern', 'scene']], 'a range that lists several values rates none of its rules');
});
