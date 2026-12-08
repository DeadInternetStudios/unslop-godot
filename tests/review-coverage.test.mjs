// The table in docs/proofs.md section 6 has to be the one the tool prints, and the tool has to
// know every section of the scraped guide. A page that grows a section, or a rule that starts
// covering one more check, fails here instead of leaving a stale number in the docs.
//
// The tool is imported, not run: it starts no processes, so this file may read it directly.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { join } from 'node:path';
import { ROOT } from './helpers.mjs';

const { SECTIONS, readCoverage, renderMarkdown, renderSummary, inStep, DEFAULT_STEAM, DEFAULT_PROOFS } = await import('../tools/review-coverage.mjs');

const archive = join(DEFAULT_STEAM, 'docs', 'store__review_process.json');
const counts = JSON.parse(readFileSync(join(DEFAULT_STEAM, 'review-counts.json'), 'utf8'));

test('the review counts agree with the private guide when available and work without it', () => {
  const page = counts;
  const dir = mkdtempSync(join(tmpdir(), 'unslop-coverage-counts-'));
  try {
    writeFileSync(join(dir, 'review-counts.json'), JSON.stringify(page));
    const exported = readCoverage(dir);
    assert.deepEqual(exported.rows, readCoverage().rows);
    assert.equal(renderMarkdown(exported), renderMarkdown());
    assert.equal(renderSummary(exported), renderSummary());
    if (existsSync(archive)) {
      const guide = JSON.parse(readFileSync(archive, 'utf8'));
      assert.equal(guide.title, page.title);
      assert.equal(guide.url, page.url);
    }
    writeFileSync(join(dir, 'review-counts.json'), JSON.stringify({ sections: [{ heading: 'Steam Cloud', count: -1 }] }));
    assert.throws(() => readCoverage(dir), /Invalid check count/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(page.sections.length > 40, `${page.sections.length} sections`);
  for (const heading of ['Installing and Launching', 'Steam Cloud', 'In-app Purchases']) {
    assert.ok(page.sections.some((s) => s.heading === heading), heading);
  }
});

test('every section of the guide is placed, and the counts add up', () => {
  const coverage = readCoverage();
  assert.equal(coverage.sections, 44);
  assert.equal(coverage.total, 74);
  assert.equal(coverage.count('build'), 34);
  assert.equal(coverage.covered, 6);
  assert.equal(coverage.uncovered, 28);
  for (const row of coverage.rows) {
    assert.ok(row.covered <= row.count);
    assert.ok(SECTIONS[row.heading], `${row.heading} is placed`);
  }
});

test('the summary names each section about the build and what it is missing', () => {
  const summary = renderSummary();
  assert.match(summary, /^44 sections, 74 checks in Review Process$/m);
  assert.match(summary, /of the 34 about the build, 6 have a shipped rule, 28 do not/);
  for (const heading of ['At Least One Build Configured', 'Steam Cloud', 'In-app Purchases']) {
    assert.ok(summary.includes(heading), `${heading} is listed`);
  }
  assert.match(summary, /gap: a prompt to leave a review/);
});

test('the table in docs/proofs.md is the one the tool prints', () => {
  const md = renderMarkdown().trim();
  const proofs = readFileSync(join(ROOT, 'docs', 'proofs.md'), 'utf8');
  assert.ok(
    proofs.includes(md),
    'docs/proofs.md carries the tool output word for word: run node tools/review-coverage.mjs --md and paste it',
  );
});

// The parser also has to detect changes in a locally refreshed full guide.
function sampleGuide() {
  if (existsSync(archive)) return JSON.parse(readFileSync(archive, 'utf8'));
  const sections = counts.sections.map(({ heading, count }) => ({
    heading, blocks: [{ type: 'list', items: Array(count).fill('example') }],
  }));
  return { title: counts.title, sections };
}

test('a section the tool does not know fails it instead of going uncounted', () => {
  const page = sampleGuide();
  const dir = mkdtempSync(join(tmpdir(), 'unslop-coverage-'));
  try {
    mkdirSync(join(dir, 'docs'), { recursive: true });
    const extra = { ...page, sections: [...page.sections, { heading: 'A Section That Is New', level: 2, blocks: [] }] };
    writeFileSync(join(dir, 'docs', 'store__review_process.json'), JSON.stringify(extra));
    assert.throws(() => readCoverage(dir), /A Section That Is New/);

    const missing = { ...page, sections: page.sections.filter((s) => s.heading !== 'Steam Cloud') };
    writeFileSync(join(dir, 'docs', 'store__review_process.json'), JSON.stringify(missing));
    assert.throws(() => readCoverage(dir), /places a section the page no longer has: Steam Cloud/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a guide that grows a check is no longer in step with the quote, and the real one is', () => {
  // The table in the prose was pasted from --md. A scraped page that gained a check makes it wrong,
  // and comparing the two is the only way to notice without re-reading the prose every time.
  const dir = mkdtempSync(join(tmpdir(), 'unslop-coverage-grow-'));
  try {
    mkdirSync(join(dir, 'docs'), { recursive: true });
    const page = sampleGuide();
    page.sections.find((s) => s.heading === 'Steam Cloud').blocks.find((b) => b.type === 'list').items.push('a new check the page grew');
    writeFileSync(join(dir, 'docs', 'store__review_process.json'), JSON.stringify(page));

    const proofs = readFileSync(DEFAULT_PROOFS, 'utf8');
    assert.equal(inStep(proofs, readCoverage(dir)), false, 'a grown guide no longer matches the quote');
    assert.equal(inStep(proofs, readCoverage(DEFAULT_STEAM)), true, 'the repository is in step with itself');
    assert.equal(inStep(proofs.replace('| Steam Cloud', '| Steam Cloud '), readCoverage(DEFAULT_STEAM)), false, 'the quote is word for word, padding included');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
