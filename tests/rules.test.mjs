// Every shipped rule has fixtures, and the fixtures say what the rule does.

import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FIXTURES, lib } from './helpers.mjs';
import { checkFixed, checkFixture, discoverRuleFixtures, loadFixture } from './harness.mjs';

const { allRules, WHY_LIMIT } = await lib('rules/registry.mjs');
const RULES_DIR = join(FIXTURES, 'rules');
const groups = discoverRuleFixtures(RULES_DIR);

for (const rule of allRules()) {
  test(`${rule.id} ships with a bad and a good fixture`, () => {
    const items = groups.get(rule.id);
    assert.ok(items, `no folder tests/fixtures/rules/${rule.id}`);
    assert.ok(items.bad.length >= 1, `${rule.id} needs a bad fixture`);
    assert.ok(items.good.length >= 1, `${rule.id} needs a good fixture`);
  });
}

test('what a scan prints under a finding is short: the measurements come after a blank line', () => {
  for (const rule of allRules()) {
    assert.ok(rule.why, `${rule.id} has no why`);
    assert.ok(rule.why.length <= WHY_LIMIT, `${rule.id}: why is ${rule.why.length} characters, at most ${WHY_LIMIT} before the blank line that starts the details`);
    assert.match(rule.why, /[.)"`]$/, `${rule.id}: why ends mid sentence: ...${rule.why.slice(-30)}`);
    assert.ok(rule.detail === null || rule.detail.length > 0, `${rule.id}: empty details`);
  }
});

for (const [id, items] of groups) {
  for (const item of items.bad) {
    test(`${id} ${item.name}: findings match the markers`, () => {
      const { fixture, problems } = checkFixture(item.path, 'bad');
      assert.deepEqual(problems, []);
      assert.ok(fixture.expected.some((m) => m.id === id), `${item.name} never expects ${id}`);
    });
  }
  for (const item of items.good) {
    test(`${id} ${item.name}: nothing is found`, () => {
      assert.deepEqual(checkFixture(item.path, 'good').problems, []);
    });
  }
  for (const item of items.fixed) {
    test(`${id} ${item.name}: the fix gives this text and a second run changes nothing`, () => {
      assert.ok(existsSync(item.bad), `${item.name} has no ${item.bad}`);
      assert.deepEqual(checkFixed(item.bad, item.path, item.tiers).problems, []);
    });
  }
}

// Code that is correct must stay silent, whichever rule might be tempted. See spec 16.4.
const FALSE_POSITIVES = join(FIXTURES, 'false-positives');
if (existsSync(FALSE_POSITIVES)) {
  for (const name of readdirSync(FALSE_POSITIVES).sort()) {
    test(`correct code stays silent: ${name}`, () => {
      assert.deepEqual(checkFixture(join(FALSE_POSITIVES, name), 'good').problems, []);
    });
  }
}

test('fixture markers are read from every fixture that carries them', () => {
  const fx = loadFixture(join(RULES_DIR, 'V001', 'bad.gd'));
  assert.ok(fx.expected.length > 0);
});
