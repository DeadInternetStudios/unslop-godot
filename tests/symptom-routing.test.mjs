// What a reader is sent to when the user only says what they see, checked against the symptoms this
// repository already keeps. The list in section 2 of SKILL.md is the router; evals/symptom-notes.json
// says which note each prompt needs. A note that is needed and never named is a reader sent nowhere.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, SKILL } from './helpers.mjs';

const routing = await import(`${ROOT}/tools/symptom-routing.mjs`);
const { SENTENCES, judge, namedInSkill, readLabels, readPrompts, renderMarkdown, tally } = routing;

const NAMED = namedInSkill();
const ROWS = judge();
const T = tally(ROWS);

test('every prompt the skill is routed to has a label, and every label a prompt', () => {
  const prompts = readPrompts();
  const labels = readLabels();
  assert.ok(prompts.length >= 60, `${prompts.length} prompts expect this skill`);
  assert.deepEqual(
    labels.map((l) => l.id).sort(),
    prompts.map((p) => p.id).sort(),
    'evals/symptom-notes.json and evals/triggers.json disagree about which prompts exist',
  );
  for (const label of labels) {
    if (label.note !== null) assert.match(label.note, /^[a-z-]+$/, `${label.id} names a strange note`);
    assert.ok(label.why && label.why.length > 8, `${label.id} does not say why`);
  }
});

test('a note a prompt needs is a note the skill has', () => {
  for (const label of readLabels()) {
    if (label.note === null) continue;
    const file = join(ROOT, 'skills', 'unslop-godot', 'references', 'domains', `${label.note}.md`);
    assert.ok(readFileSync(file, 'utf8').startsWith('# '), `${label.note}.md is not a note`);
  }
});

test('section 2 names every note these prompts need', () => {
  assert.ok(NAMED.length >= 13, `section 2 names ${NAMED.length} notes`);
  assert.equal(T.notNamed, 0, `prompts need notes section 2 never names: ${[...new Set(ROWS.filter((r) => r.verdict === 'not named').map((r) => r.needs))].join(' ')}`);
  assert.equal(T.named, T.needsNote, `${T.notNamed} of ${T.needsNote} prompts are sent nowhere`);
});

test('the notes it names are the notes that exist, and no others', () => {
  const dir = join(SKILL, 'references', 'domains');
  const exist = readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
  assert.ok(exist.length >= 19, `${exist.length} notes exist`);
  for (const note of NAMED) assert.ok(exist.includes(note), `section 2 names ${note}.md, which does not exist`);
});

test('every sentence in the table is a sentence the skill writes', () => {
  const skill = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
  for (const sentence of SENTENCES) {
    assert.ok(skill.includes(sentence.writes), `SKILL.md no longer says ${sentence.writes}`);
    for (const note of sentence.notes) assert.ok(NAMED.includes(note), `the table sends ${note} but section 2 does not name it`);
  }
});

test('the generated table can be rebuilt and says what was measured', () => {
  const md = renderMarkdown(ROWS);
  assert.match(md, /\| prompts that need a note \| \d+ \|/);
  assert.match(md, new RegExp(`\\| … and need one it never names \\| ${T.notNamed} \\|`));
  assert.equal(T.notNamed, 0);
  assert.ok(T.noNote > 0, 'no prompt is a plain review or version question');
});

test('a note missing from section 2 is caught, not waved through', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-routing-'));
  try {
    const fake = join(dir, 'SKILL.md');
    writeFileSync(fake, '# x\n\n## When the user only says what they see\n\n`ui.md` and `audio.md`.\n\n## 4. Review\n');
    const named = namedInSkill(fake);
    assert.deepEqual(named, ['ui', 'audio']);
    const rows = judge(readPrompts(), readLabels(), named);
    assert.ok(tally(rows).notNamed > 0, 'a short list of notes should leave prompts unreachable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
