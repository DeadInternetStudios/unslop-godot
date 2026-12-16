// What a storefront's review guide asks for, and how much of it this tool can see.
//
//   node tools/review-coverage.mjs [--md] [--check] [--steam DIR]
//
// Read the private guide if present, or the per-section counts in source archives.
// Count the checks the guide lists and report, for each
// section, what the check needs (the build, the Steamworks back end, the store page, or a
// person), which shipped rule or reference page looks for it, and how many of the section's
// checks that actually covers.
//
// `covered` is a count of checks, not a yes: a section whose rule catches one of its four
// checks is not a covered section. The mapping below is the judgement, and it is the part to
// argue with. Every section of the scraped page must appear in it, so a page that grows a
// section fails here instead of quietly going uncounted.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where a check lives:
 *   build   the game itself: code, scenes, files, or the export settings in the project
 *   config  the Steamworks back end: depots, packages, launch options, store settings
 *   page    the store page: text, pictures, video, tags
 *   process what a person does before submitting: play it, test it, tell us how
 *
 * `covered` counts the section's checks that a rule or a reference page looks for, and `by`
 * names them. `gaps` are the checks nothing looks for, which is what the last column is for.
 */
export const SECTIONS = {
  '(top of the page)': { kind: 'process' },
  'Submitting a Store Page for Review': { kind: 'process' },
  'Basic Info': { kind: 'page' },
  Descriptions: { kind: 'page' },
  'Content Survey': { kind: 'page' },
  'Planned Release Date': { kind: 'process' },
  'System Requirements': { kind: 'page' },
  'Controller Support Description': { kind: 'page' },
  'VR Support Description': { kind: 'page' },
  Screenshots: { kind: 'page' },
  'Capsule Images & Library Assets': { kind: 'page' },
  'Support Info': { kind: 'page' },
  'Developer and Publisher Names': { kind: 'page' },
  'Store Page Descriptive Tags': { kind: 'page' },
  'Anti-Cheat Service': { kind: 'page' },
  'Reviewing Early Access Store Pages': { kind: 'process' },
  'Reviewing Adult Content': { kind: 'process' },
  'Submitting a Game Build for Review': { kind: 'process' },
  'Platform Support Matches': { kind: 'config' },
  Pricing: { kind: 'page' },
  Trailers: { kind: 'page' },
  'App Configuration': { kind: 'config' },
  'At Least One Depot Configured': { kind: 'config' },
  'At Least One Build Configured': {
    kind: 'build',
    covered: 2,
    by: ['X011'],
    gaps: ['the data folder name beside the executable'],
  },
  'Played Through Steam for Five Minutes': { kind: 'process' },
  'Install Directory Set': { kind: 'config' },
  'Common Redistributables': {
    kind: 'build',
    gaps: ['a Release build with no debug C++ runtime'],
  },
  'Depot Languages Configured': { kind: 'config' },
  'Store And Devcomp Packages Match': { kind: 'config' },
  'Package Includes Windows / macOS Depot': { kind: 'config' },
  'All Depots Attached': { kind: 'config' },
  'Workshop Title & Custom Branding Image': { kind: 'page' },
  'Achievements Configured': {
    kind: 'build',
    gaps: ['achievements that unlock in the build'],
  },
  'Steam Input API Configuration': { kind: 'config' },
  'During Your Game Test': { kind: 'process' },
  'Installing and Launching': {
    kind: 'build',
    covered: 1,
    by: ['X012'],
    gaps: ['a crash on launch'],
  },
  'Supported Features': {
    kind: 'build',
    covered: 1,
    by: ['X015'],
    gaps: ['captions for non-verbal audio', 'stats and leaderboards', 'the number of players'],
  },
  'Steam Cloud': {
    kind: 'build',
    covered: 1,
    by: ['X013'],
    gaps: ['a save path the cloud is pointed at', 'a quota big enough'],
  },
  Languages: {
    kind: 'build',
    gaps: ['a translation for every listed language'],
  },
  'Comparing Build with Store Page': { kind: 'page', gaps: ['a feature the page shows and the build lacks'] },
  'EULAs, Third-party Accounts, and Fine Print': { kind: 'page' },
  'In-app Purchases': {
    kind: 'build',
    covered: 1,
    by: ['X014'],
    gaps: ['sandbox API calls left in', 'in-app purchases in a demo'],
  },
  'Other things we check': {
    kind: 'build',
    gaps: ['a prompt to leave a review', 'an in-app advertisement'],
  },
  'Reviewing Trading Cards and Community Items': { kind: 'page' },
};

/** Where the scraped archive lives when the tool is run from anywhere. */
export const DEFAULT_STEAM = fileURLToPath(new URL('../steam', import.meta.url));
/** The document that quotes the `--md` table, and has to stay word for word in step with it. */
export const DEFAULT_PROOFS = fileURLToPath(new URL('../docs/proofs.md', import.meta.url));

/**
 * Every section of the scraped guide, with its checks counted and placed. Throws when the page
 * and SECTIONS disagree, which is the guard that keeps a new section from going uncounted.
 */
export function readCoverage(steamDir = DEFAULT_STEAM) {
  const archive = join(steamDir, 'docs', 'store__review_process.json');
  const full = existsSync(archive);
  const page = JSON.parse(readFileSync(full ? archive : join(steamDir, 'review-counts.json'), 'utf8'));
  const rows = [];
  const unknown = [];
  for (const section of page.sections) {
    const heading = section.heading ?? '(top of the page)';
    const count = full
      ? section.blocks.filter((b) => b.type === 'list').reduce((n, b) => n + b.items.length, 0)
      : section.count;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Invalid check count for ${heading}`);
    const known = SECTIONS[heading];
    if (!known) {
      unknown.push(heading);
      continue;
    }
    if ((known.covered ?? 0) > count) {
      throw new Error(`${heading} says ${known.covered} of its checks are covered but lists ${count}`);
    }
    rows.push({
      heading,
      count,
      kind: known.kind,
      covered: Math.min(known.covered ?? 0, count),
      by: known.by ?? [],
      gaps: known.gaps ?? [],
    });
  }
  if (unknown.length) {
    throw new Error(`the page has a section this file does not place: ${unknown.join(', ')}\nadd it to SECTIONS in tools/review-coverage.mjs`);
  }
  const missed = Object.keys(SECTIONS).filter((h) => !rows.some((r) => r.heading === h));
  if (missed.length) throw new Error(`this file places a section the page no longer has: ${missed.join(', ')}`);
  return { title: page.title, sections: page.sections.length, rows, ...totals(rows) };
}

function totals(rows) {
  const byKind = (kind) => rows.filter((r) => r.kind === kind && r.count);
  const count = (kind) => byKind(kind).reduce((n, r) => n + r.count, 0);
  const covered = byKind('build').reduce((n, r) => n + r.covered, 0);
  const total = rows.reduce((n, r) => n + r.count, 0);
  return { byKind, count, total, covered, uncovered: count('build') - covered };
}

/** True when the prose quotes the table the guide produces now. */
export function inStep(proofs, coverage) {
  return proofs.includes(renderMarkdown(coverage).trim());
}

/** The table of `docs/proofs.md`: the checks about the build, and what looks for each. */
export function renderMarkdown(coverage = readCoverage()) {
  const line = (cells) => `| ${cells.join(' | ')} |`;
  const out = [line(['Section', 'Checks', 'Looked for by', 'Still unchecked']), line(['---', '---:', '---', '---'])];
  for (const row of coverage.byKind('build')) {
    const covers = row.covered ? `${row.covered}/${row.count} by ${row.by.map((c) => `\`${c}\``).join(', ')}` : '—';
    const gaps = row.gaps.length ? row.gaps.join('; ') : '—';
    out.push(line([row.heading, String(row.count), covers, gaps]));
  }
  const need = (n) => `${n} need${n === 1 ? 's' : ''}`;
  out.push('');
  out.push(
    `Of the ${coverage.total === 1 ? '1 check' : `${coverage.total} checks`} in the guide, ${need(coverage.count('build'))} the build, ` +
      `${need(coverage.count('config'))} the Steamworks back end, ${need(coverage.count('page'))} the store page, ` +
      `${need(coverage.count('process'))} a person. These are the ${coverage.count('build')} about the build: ` +
      `${coverage.covered} have a shipped rule, ${coverage.uncovered} do not.`,
  );
  return `${out.join('\n')}\n`;
}

/** The same, as a summary a terminal can read. */
export function renderSummary(coverage = readCoverage()) {
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const out = [`${plural(coverage.sections, 'section')}, ${plural(coverage.total, 'check')} in ${coverage.title}`];
  for (const kind of ['build', 'config', 'page', 'process']) {
    out.push(`  ${kind.padEnd(8)} ${String(coverage.count(kind)).padStart(3)} checks, in ${plural(coverage.byKind(kind).length, 'section')}`);
  }
  out.push(`  of the ${coverage.count('build')} about the build, ${coverage.covered} have a shipped rule, ${coverage.uncovered} do not`);
  for (const row of coverage.byKind('build')) {
    const mark = row.covered ? `${row.covered}/${row.count} by ${row.by.join(', ')}` : 'nothing looks for it';
    out.push(`  ${row.heading.padEnd(46)} ${mark}`);
    for (const gap of row.gaps) out.push(`  ${''.padEnd(46)} gap: ${gap}`);
  }
  return `${out.join('\n')}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--steam');
  try {
    const coverage = readCoverage(at === -1 ? DEFAULT_STEAM : args[at + 1]);
    if (args.includes('--check')) {
      // The guide is scraped, so a section can grow or be reworded without this file noticing. What
      // this file cannot see is the table in the prose: it was pasted from `--md`, and a scraped page
      // that gained a check makes that table wrong. Compare them rather than trusting the date.
      const proofs = readFileSync(DEFAULT_PROOFS, 'utf8');
      if (!inStep(proofs, coverage)) {
        console.error('docs/proofs.md is out of date: run `node tools/review-coverage.mjs --md` and paste the table in');
        process.exitCode = 1;
      } else {
        console.log(`${coverage.sections} sections, ${coverage.total} checks, and docs/proofs.md says the same`);
      }
      process.exit(process.exitCode ?? 0);
    }
    process.stdout.write(args.includes('--md') ? renderMarkdown(coverage) : renderSummary(coverage));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
