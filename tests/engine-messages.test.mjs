// The message table: what the engine prints, and the rule `check` gives it.
//
// The cases are in tests/fixtures/engine-messages.mjs and the table in docs/phase0.md section 3g.
// Without an engine these tests hold the three to one another and to the patterns in
// engine/messages.mjs. With one (UNSLOP_ENGINE_TESTS=<binary> node --test tests/engine-messages.test.mjs)
// the last test has that engine load every case and checks what it prints.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CASES, PROJECT_FILES, PROJECT_GODOT, RUNTIME_EXAMPLES } from './fixtures/engine-messages.mjs';
import { lib, ROOT } from './helpers.mjs';

const posix = process.platform !== 'win32';
await lib('rules/index.mjs');
const { classifyMessage, PATTERNS } = await lib('engine/messages.mjs');
const { Facts } = await lib('facts.mjs');
const { askEngine, findGodotBinaries, resetEngineHealth } = await lib('engine/oracle.mjs');
for (const key of ['UNSLOP_GODOT', 'GODOT_BIN', 'GODOT', 'GODOT4']) delete process.env[key];

const doc = readFileSync(join(ROOT, 'docs', 'phase0.md'), 'utf8');

/** The rows of the table under the heading that starts with `start`: [case, message, rule]. */
function tableUnder(start) {
  const lines = doc.split('\n');
  const at = lines.findIndex((l) => l.startsWith(start));
  assert.ok(at >= 0, `docs/phase0.md has no heading "${start}"`);
  const rows = [];
  for (const line of lines.slice(at + 1)) {
    if (/^## /.test(line)) break;
    const m = /^\| `([a-z0-9-]+)` \| (.+) \| ([A-Z]\d{3}|none)\*? \|/.exec(line);
    if (m) rows.push([m[1], m[2], m[3]]);
  }
  return rows;
}

const facts = Facts.load({ target: '4.7.2' });
const ruleOf = (message) => classifyMessage(message, { facts }).rule;

test('every case has a file of its own, a rule that exists or none, and a message the table can quote', () => {
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
  assert.equal(new Set(CASES.map((c) => c.file)).size, CASES.length);
  for (const c of CASES) {
    assert.ok(c.example && c.source, c.id);
    assert.ok(c.rule === null || /^[A-Z]\d{3}$/.test(c.rule), c.id);
  }
});

test('the message the fixture quotes is the rule the fixture says, under the facts of 4.7.2', () => {
  for (const c of [...CASES, ...RUNTIME_EXAMPLES.map((r) => ({ id: r.rule, ...r }))]) {
    assert.equal(ruleOf(c.example), c.rule, `${c.id}: ${c.example}`);
  }
});

test('every pattern of the message table is quoted by a case', () => {
  const quoted = [...CASES.map((c) => c.example), ...RUNTIME_EXAMPLES.map((r) => r.example)];
  const unquoted = PATTERNS.filter((p) => !quoted.some((q) => p.re.test(q))).map((p) => String(p.re));
  assert.deepEqual(unquoted, []);
  for (const q of quoted) assert.ok(PATTERNS.some((p) => p.re.test(q)), q);
});

test('docs/phase0.md section 3g lists the cases, in order, with the message and rule of the fixture', () => {
  const rows = tableUnder('## 3g');
  assert.deepEqual(rows.map((r) => r[0]), CASES.map((c) => c.id));
  for (const [id, message, rule] of rows) {
    const c = CASES.find((x) => x.id === id);
    assert.equal(message.replace(/^`|`$/g, ''), c.example, id);
    assert.equal(rule, c.rule ?? 'none', id);
  }
  for (const r of RUNTIME_EXAMPLES) assert.ok(doc.includes(r.example), r.example);
});

// ---------------------------------------------------------------------------
// with a real engine: UNSLOP_ENGINE_TESTS=<binary> node --test tests/engine-messages.test.mjs

test('with a real engine each case is printed and given the rule the table says', { skip: !posix || !process.env.UNSLOP_ENGINE_TESTS || process.env.UNSLOP_ENGINE_TESTS === '1', timeout: 300_000 }, async () => {
  const binary = process.env.UNSLOP_ENGINE_TESTS;
  const engine = findGodotBinaries({ explicit: binary, search: false })[0];
  assert.ok(engine, `${binary} is not a Godot binary`);
  const dir = mkdtempSync(join(tmpdir(), 'unslop-messages-test-'));
  try {
    resetEngineHealth();
    writeFileSync(join(dir, 'project.godot'), PROJECT_GODOT);
    for (const [file, text] of Object.entries(PROJECT_FILES)) writeFileSync(join(dir, file), text);
    for (const c of CASES) {
      writeFileSync(join(dir, c.file), c.source);
      for (const [file, text] of Object.entries(c.also ?? {})) writeFileSync(join(dir, file), text);
    }
    const asked = await askEngine(dir, CASES.map((c) => c.file), { godot: engine.path, deep: true });
    assert.ok(asked.finished, 'the engine loaded every file');
    const here = Facts.load({ target: engine.version });
    for (const c of CASES) {
      const said = [
        ...asked.errors.filter((e) => e.file === c.file),
        ...asked.warnings.filter((e) => e.file === c.file),
        ...asked.problems.filter((e) => e.file === c.file).map((e) => ({ ...e, line: null })),
        ...(c.setAside ? asked.suppressed.filter((e) => e.file === c.file) : []),
      ];
      assert.ok(said.length > 0, `${engine.version} printed nothing for ${c.id}`);
      const rules = said.map((e) => classifyMessage(e.message, { facts: here }).rule);
      assert.ok(rules.includes(c.rule), `${engine.version}, ${c.id}: ${said.map((e) => e.message).join(' | ')} gave ${rules.join(', ')}, not ${c.rule}`);
      if (c.line) {
        const lines = said.map((e) => e.line);
        const early = c.mayBeOneEarly ? c.line - 1 : c.line;
        assert.ok(lines.some((l) => l === c.line || l === early), `${engine.version}, ${c.id}: line ${lines.join(', ')}, not ${c.line}`);
      }
      if (/^4\.7\./.test(engine.version)) assert.ok(said.some((e) => e.message === c.example), `${c.id}: 4.7.x printed ${said.map((e) => e.message).join(' | ')}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
