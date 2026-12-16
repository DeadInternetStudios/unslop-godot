// A script the parser cannot read is a script the rules cannot see. The scan says so, instead of
// reading as a clean project, and says it only for code that really does not read: a string that
// runs over a line end is valid Godot 4, and a file in Godot 4 syntax never counts.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { projectGodot } from './harness.mjs';
import { lib, runCli } from './helpers.mjs';

const { tokenize } = await lib('gdscript/lexer.mjs');
const { parseGDScript } = await lib('gdscript/parser.mjs');

const roots = [];
after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

function make(files) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-unreadable-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return root;
}

const OK = 'extends Node\n\nfunc _ready():\n\tprint(1)\n';
const UNTERMINATED = 'extends Node\n\nfunc _ready():\n\tprint("hello\n';
const BAD_PARAMS = 'extends Node\n\nfunc f(:\n\tpass\n';
const MULTILINE = 'extends Node\n\nvar intro = "Welcome to the game!\nPress space to start."\n\nfunc _ready():\n\tvar s = \'one\ntwo\'\n\tprint(intro, s)\n';

test('a string with one quote runs over a line end to its closing quote, as the engine reads it', () => {
  const { tokens, errors } = tokenize(MULTILINE);
  const strings = tokens.filter((t) => t.t === 'str');
  assert.deepEqual(strings.map((t) => t.content), ['Welcome to the game!\nPress space to start.', 'one\ntwo']);
  assert.ok(strings.every((t) => t.ok));
  assert.deepEqual(errors, []);
  assert.deepEqual(parseGDScript(MULTILINE).errors, []);
  assert.equal(tokens.find((t) => t.t === 'kw' && t.v === 'func').l, 6, 'the lines after the string are still counted');
});

test('a string that is never closed ends with its line, and says so, so the rest of the file still reads', () => {
  const src = 'extends Node\n\nvar s = "hello\nvar t = 2\n\nfunc _ready():\n\tpass\n';
  const { errors } = tokenize(src);
  assert.deepEqual(errors, [{ line: 3, message: 'unterminated string' }], 'at the line of its opening quote');
  const ast = parseGDScript(src);
  assert.deepEqual(ast.body.map((n) => n.type), ['ExtendsDecl', 'VarDecl', 'VarDecl', 'FuncDecl'], 'the lines after it are code, not more of the string');
});

test('a scan names the scripts it could not read, with the first thing it stopped at, in text and in JSON', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'ok.gd': OK, 'torn.gd': UNTERMINATED, 'params.gd': BAD_PARAMS });
  const text = await runCli(['scan', root, '--no-color']);
  assert.match(text.out, /· 3 scripts · no findings in what it could read ·/, 'the summary does not say a bare "no findings" over a script it could not read');
  assert.match(text.out, /\n2 scripts did not read cleanly: params\.gd:3, torn\.gd:4 \(a string is never closed\)\. Some checks could not run on the part the scan could not read, so treat the findings for them as a minimum\. .* check .* has Godot load the project and say what is wrong\./);
  assert.doesNotMatch(text.out, /expected a parameter name|unterminated string/, 'the parser\'s own words mean nothing to a person who has just started');
  assert.equal(text.code, 1, 'a script that did not read fails the check whatever --fail-on asks: the exit code agrees with the sheet');
  const jsonScan = await runCli(['scan', root, '--json']);
  assert.equal(jsonScan.code, 1, '--json exits the same way');
  const json = JSON.parse(jsonScan.out);
  assert.deepEqual(json.stats.unreadable, [{ file: 'params.gd', line: 3, message: 'expected a parameter name' }, { file: 'torn.gd', line: 4, message: 'unterminated string' }]);
  assert.equal(json.counts.unreadable, 2, 'counts.unreadable says how many scripts the scan could not read in full');
  assert.deepEqual(json.findings, []);
  const short = await runCli(['scan', root, '--short']);
  assert.doesNotMatch(short.out, /did not read cleanly/, '--short is the findings and nothing else');
});

test('three are named and the rest counted; one reads as one', async () => {
  const many = make({ 'project.godot': projectGodot('4.3'), ...Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((n) => [`${n}.gd`, UNTERMINATED])) });
  const text = await runCli(['scan', many, '--no-color']);
  assert.match(text.out, /\n5 scripts did not read cleanly: a\.gd:4 \(a string is never closed\), b\.gd:4 \(a string is never closed\), c\.gd:4 \(a string is never closed\) and 2 more\. /);
  const one = await runCli(['scan', make({ 'project.godot': projectGodot('4.3'), 'torn.gd': UNTERMINATED }), '--no-color']);
  assert.match(one.out, /\n1 script did not read cleanly: torn\.gd:4 \(a string is never closed\)\. Some checks could not run on the part the scan could not read, so treat the findings for it as a minimum\. /);
});

test('code that reads says nothing: a string over two lines, Godot 4 syntax, and a scan of one clean file', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'ok.gd': OK, 'multi.gd': MULTILINE, 'torn.gd': UNTERMINATED });
  const clean = make({ 'project.godot': projectGodot('4.3'), 'ok.gd': OK, 'multi.gd': MULTILINE });
  const text = await runCli(['scan', clean, '--no-color']);
  assert.doesNotMatch(text.out, /did not read cleanly/);
  assert.deepEqual(JSON.parse((await runCli(['scan', clean, '--json'])).out).stats.unreadable, []);
  const one = await runCli(['scan', join(root, 'ok.gd'), '--no-color']);
  assert.doesNotMatch(one.out, /did not read cleanly/, 'a scan of one file says nothing of the others');
});

test('the report says it too, so a clean report does not stand over a script it could not read', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'ok.gd': OK, 'torn.gd': UNTERMINATED });
  const report = await runCli(['report', root]);
  assert.match(report.out, /\*\*How this was checked:\*\* statically-verified: [^\n]*Scan \(Godot facts [^)]*\); 1 script did not read cleanly: torn\.gd:4 \(a string is never closed\), so the scan may have missed findings in it\.\n$/);
  assert.match(report.out, /\nNothing found in what the scan could read\.\n/, 'and the line above it does not claim more');
  const json = JSON.parse((await runCli(['report', root, '--json'])).out);
  assert.ok(json.report.how_checked.some((c) => /^1 script did not read cleanly: torn\.gd:4 \(a string is never closed\)/.test(c)));
  const fine = await runCli(['report', make({ 'project.godot': projectGodot('4.3'), 'ok.gd': OK })]);
  assert.doesNotMatch(fine.out, /did not read cleanly/);
});

test('a Godot 3 script is unreadable to Godot 4 and the data says so, but the sheet does not list a line that a finding already names', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'old.gd': 'extends Node\n\nexport var hp = 3\nonready var label = $Label\n\nfunc _ready():\n\tpass\n' });
  const text = await runCli(['scan', root, '--no-color']);
  assert.match(text.out, /V002/, 'the findings that name the cause are there');
  assert.doesNotMatch(text.out, /did not read cleanly/, 'the V002 on line 3 is the explanation, so the footer does not tell the opposite');
  const json = JSON.parse((await runCli(['scan', root, '--json'])).out);
  assert.deepEqual(json.stats.unreadable.map((u) => `${u.file}:${u.line}`), ['old.gd:3'], 'the data keeps every script that did not read');
  assert.doesNotMatch((await runCli(['report', root])).out, /did not read cleanly/);
});

test('a script that the sheet names and one that it does not: only the second is listed as unread', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'old.gd': 'extends Node\n\nexport var hp = 3\n', 'torn.gd': UNTERMINATED });
  const text = await runCli(['scan', root, '--no-color']);
  assert.match(text.out, /\n1 script did not read cleanly: torn\.gd:4 \(a string is never closed\)\. /);
  assert.doesNotMatch(text.out, /old\.gd:3 \(/);
  assert.match(text.out, /· 2 scripts · 1 finding \(1 error\) ·/, 'the summary counts the finding, and does not claim "no findings"');
});

test('a project whose only script is torn does not close as a clean scan', async () => {
  const root = make({ 'project.godot': projectGodot('4.3'), 'torn.gd': UNTERMINATED });
  const text = await runCli(['scan', root, '--no-color']);
  const lines = text.out.trimEnd().split('\n');
  assert.match(lines.find((l) => l.startsWith('unslop-godot · ')), /no findings in what it could read/);
  assert.match(lines.at(-1), /^1 script did not read cleanly: torn\.gd:4 \(a string is never closed\)\./, 'the reason is the last thing on screen');
});
