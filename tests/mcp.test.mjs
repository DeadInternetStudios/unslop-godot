// The MCP server: the protocol on one side, the commands on the other. It must answer every line it
// is sent, say nothing else on standard output, and give the model the same words the terminal gets.

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { fakeProbeEngine } from './fake-probe.mjs';
import { projectGodot } from './harness.mjs';
import { FIXTURES, fakeGodot, lib, runCli } from './helpers.mjs';

const posix = process.platform !== 'win32';
const rpc = await lib('mcp/rpc.mjs');
const { mcp, INSTRUCTIONS } = await lib('cli/commands/mcp.mjs');
const { LONG_SHEET, buildTools, result } = await lib('mcp/tools.mjs');
const { resetEngineHealth } = await lib('engine/oracle.mjs');

const GODOT3 = 'extends KinematicBody2D\n\nvar speed = 200\n\nfunc _physics_process(delta):\n\tvar v = Vector2(speed, 0)\n\tv = move_and_slide(v)\n';
const LAB = join(FIXTURES, 'probe', 'lab');

const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
const call = (id, name, args) => request(id, 'tools/call', { name, arguments: args });

/** Send lines to a real server and return every line it wrote, parsed. Every line must be JSON. */
async function talk(messages, options = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks = [];
  output.on('data', (c) => chunks.push(c));
  const done = mcp([], { input, output, ...options });
  for (const m of messages) input.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`);
  input.end();
  assert.equal(await done, 0);
  return Buffer.concat(chunks).toString('utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

const one = async (message) => (await talk([message]))[0];
const text = (reply) => reply.result.content[0].text;

function project(files = { 'player.gd': GODOT3 }) {
  const root = mkdtempSync(join(tmpdir(), 'unslop-mcp-'));
  writeFileSync(join(root, 'project.godot'), projectGodot('4.2'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

// ----- the protocol ------------------------------------------------------------------------------

test('initialize answers with the version the client asked for, the tools capability and what the model should know', async () => {
  const reply = await one(request(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } }));
  assert.equal(reply.jsonrpc, '2.0');
  assert.equal(reply.id, 1);
  assert.equal(reply.result.protocolVersion, '2025-03-26');
  assert.deepEqual(reply.result.capabilities, { tools: { listChanged: false } });
  assert.equal(reply.result.serverInfo.name, 'unslop-godot');
  assert.match(reply.result.serverInfo.version, /^\d+\.\d+\.\d+/);
  assert.equal(reply.result.instructions, INSTRUCTIONS);
  for (const word of ['unslop_version', 'unslop_lookup', 'unslop_scan', 'unslop_fix', 'unslop_playtest', 'engine-verified']) assert.ok(INSTRUCTIONS.includes(word), word);

  assert.equal((await one(request(2, 'initialize', { protocolVersion: '1999-01-01' }))).result.protocolVersion, rpc.PROTOCOLS[0], 'a version it does not know gets the newest it does');
  assert.equal((await one(request(3, 'initialize'))).result.protocolVersion, rpc.PROTOCOLS[0]);
  assert.equal((await one(request(4, 'initialize', { protocolVersion: '2024-11-05' }))).result.protocolVersion, '2024-11-05');
});

test('tools/list names the tools the instructions mention, each with a schema a model can use', async () => {
  const reply = await one(request(1, 'tools/list'));
  const tools = reply.result.tools;
  assert.deepEqual(tools.map((t) => t.name), ['unslop_version', 'unslop_scan', 'unslop_upgrade', 'unslop_fix', 'unslop_check', 'unslop_probe', 'unslop_playtest', 'unslop_lookup', 'unslop_explain', 'unslop_report']);
  for (const t of tools) {
    assert.ok(t.description.length > 80, `${t.name} has a description that says when to use it`);
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false, `${t.name} refuses arguments it does not know`);
    assert.ok(t.title);
    assert.ok(INSTRUCTIONS.includes(t.name) || ['unslop_explain', 'unslop_report', 'unslop_check', 'unslop_probe'].includes(t.name) || t.name === 'unslop_version');
  }
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.deepEqual(byName.unslop_lookup.inputSchema.required, ['name']);
  assert.equal(byName.unslop_explain.inputSchema.required, undefined, 'a rule or a message: neither is required alone');
  assert.deepEqual(Object.keys(byName.unslop_explain.inputSchema.properties).sort(), ['format', 'godot', 'message', 'project', 'rule'], 'no file name: a model cannot ask the server to read a file of its choice');
  const hints = (name) => { const { title, ...rest } = byName[name].annotations; assert.equal(title, byName[name].title, `${name} has the title it lists`); return rest; };
  for (const name of ['unslop_lookup', 'unslop_explain']) {
    assert.deepEqual(hints(name), { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, `${name} changes nothing and reaches nothing outside`);
  }
  for (const name of ['unslop_scan', 'unslop_check', 'unslop_probe']) {
    assert.deepEqual(hints(name), { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }, `${name} leaves the code alone but writes .unslop/state.json into the project, so it is not read-only`);
    assert.match(byName[name].description, /\.unslop folder/, `${name} says where its notes go`);
  }
  for (const name of ['unslop_version', 'unslop_upgrade']) {
    assert.equal(hints(name).readOnlyHint, false, `${name} can launch a project-configured executable`);
  }
  assert.deepEqual(hints('unslop_playtest'), { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }, 'game code can have side effects beyond the temporary copy');
  const playtest = byName.unslop_playtest.inputSchema.properties;
  assert.deepEqual(Object.keys(playtest).sort(), ['binary', 'format', 'godot', 'project', 'scene', 'steps', 'timeout']);
  assert.equal(playtest.steps.type, 'array');
  assert.equal(playtest.steps.maxItems, 64);
  assert.equal(playtest.steps.items.maxLength, 512);
  assert.match(playtest.steps.description, /button emits pressed/);
  assert.equal(playtest.timeout.minimum, 5);
  assert.equal(playtest.timeout.maximum, 600);
  assert.equal(playtest.timeout.default, 60);
  assert.deepEqual(hints('unslop_fix'), { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }, 'a fix rewrites files in the project, so a host is told to ask first; the backup is the way back, and the second run does the same');
  assert.match(byName.unslop_fix.description, /first line of the answer names the project/, 'the description says that a write names the project it changed');
  assert.ok('short' in byName.unslop_scan.inputSchema.properties, 'a long scan can be asked for one line a finding');
  assert.match(byName.unslop_scan.inputSchema.properties.format.description, /not both/, 'a model is told to ask for text or json, not both');
  assert.deepEqual(hints('unslop_report'), { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }, 'a report ends the session, so asking twice is not the same');
  assert.deepEqual(Object.keys(byName.unslop_fix.inputSchema.properties).sort(), ['apply', 'backup', 'files', 'format', 'godot', 'only', 'project', 'skip', 'tier']);
  assert.ok(!('allow_dirty' in byName.unslop_fix.inputSchema.properties), 'the tool never offers to skip the safety net');
});

test('ping is answered; notifications are not', async () => {
  const out = await talk([request(1, 'ping'), { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 9 } }, { jsonrpc: '2.0', method: 'something/else' }, request(2, 'ping')]);
  assert.deepEqual(out, [{ jsonrpc: '2.0', id: 1, result: {} }, { jsonrpc: '2.0', id: 2, result: {} }]);
});

test('what is not a request is answered with the error JSON-RPC names for it', async () => {
  const out = await talk(['this is not json', '42', '{"jsonrpc":"1.0","id":5,"method":"ping"}', '{"jsonrpc":"2.0","id":6}', request(7, 'resources/list'), '[]', '']);
  assert.equal(out.length, 6, 'the empty line is skipped, the others are answered');
  assert.deepEqual(out[0], { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'the line is not JSON' } });
  assert.equal(out[1].error.code, -32600);
  assert.equal(out[1].id, null);
  assert.equal(out[2].error.code, -32600);
  assert.equal(out[2].id, 5, 'the id is kept when there is one');
  assert.equal(out[3].error.code, -32600);
  assert.deepEqual(out[4], { jsonrpc: '2.0', id: 7, error: { code: -32601, message: 'resources/list is not supported' } });
  assert.equal(out[5].error.code, -32600, 'an empty batch');
});

test('a batch is answered as one array, in order, without answers for notifications', async () => {
  const [batch] = await talk([JSON.stringify([request(1, 'ping'), { jsonrpc: '2.0', method: 'notifications/initialized' }, request(2, 'tools/list')])]);
  assert.equal(Array.isArray(batch), true);
  assert.deepEqual(batch.map((r) => r.id), [1, 2]);
  assert.equal(batch[1].result.tools.length, 10);
  assert.deepEqual(await talk([JSON.stringify([{ jsonrpc: '2.0', method: 'notifications/initialized' }])]), [], 'a batch of notifications gets no answer at all');
});

test('a line that ends the input without a newline is still answered', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks = [];
  output.on('data', (c) => chunks.push(c));
  const done = mcp([], { input, output });
  input.write(JSON.stringify(request(1, 'ping')));
  input.end();
  await done;
  assert.equal(Buffer.concat(chunks).toString('utf8'), '{"jsonrpc":"2.0","id":1,"result":{}}\n');
});

test('a request split across chunks is read whole, and two in one chunk are both answered', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks = [];
  output.on('data', (c) => chunks.push(c));
  const done = mcp([], { input, output });
  const a = JSON.stringify(request(1, 'ping'));
  input.write(a.slice(0, 10));
  await new Promise((r) => setImmediate(r));
  input.write(`${a.slice(10)}\n${JSON.stringify(request(2, 'ping'))}\n${JSON.stringify(request(3, 'ping'))}\n`);
  input.end();
  await done;
  assert.deepEqual(Buffer.concat(chunks).toString('utf8').trim().split('\n').map((l) => JSON.parse(l).id), [1, 2, 3]);
});

test('requests are answered one at a time, in order, even when an earlier one is slow', async () => {
  const log = [];
  const slow = { name: 'slow', title: 'slow', description: 'x', inputSchema: { type: 'object' }, async run() { log.push('slow start'); await new Promise((r) => setTimeout(r, 60)); log.push('slow end'); return { text: 'slow done' }; } };
  const fast = { name: 'fast', title: 'fast', description: 'x', inputSchema: { type: 'object' }, async run() { log.push('fast'); return { text: 'fast done' }; } };
  const out = await talk([call(1, 'slow', {}), call(2, 'fast', {})], { tools: [slow, fast] });
  assert.deepEqual(out.map((r) => r.id), [1, 2]);
  assert.deepEqual(log, ['slow start', 'slow end', 'fast'], 'two engines never run at once');
});

test('what a tool prints by mistake never reaches the protocol stream', async () => {
  const noisy = { name: 'noisy', title: 'noisy', description: 'x', inputSchema: { type: 'object' }, async run() { const { io } = await lib('cli/io.mjs'); io.out('STRAY TEXT\n'); return { text: 'fine' }; } };
  const written = [];
  const real = process.stderr.write;
  process.stderr.write = (chunk) => { written.push(String(chunk)); return true; };
  let out;
  try {
    out = await talk([call(1, 'noisy', {})], { tools: [noisy] });
  } finally {
    process.stderr.write = real;
  }
  assert.equal(text(out[0]), 'fine');
  assert.deepEqual(written, ['STRAY TEXT\n'], 'it went to standard error');
});

test('structuredContent is kept for an object and left out for anything else; an error says its code and message and nothing more', async () => {
  const outputs = [{ text: 'a', structured: { n: 1 } }, { text: 'b', structured: [1, 2] }, { text: 'c', structured: 5 }, { text: 'd', structured: null }, { text: 'e' }];
  const tools = outputs.map((out, i) => ({ name: `t${i}`, title: 't', description: 'd', inputSchema: { type: 'object' }, run: async () => out }));
  const server = rpc.createServer({ info: { name: 'x', version: '0' }, instructions: '', tools });
  const results = [];
  for (let i = 0; i < outputs.length; i++) results.push((await server.handle(call(i, `t${i}`, {}))).result);
  assert.deepEqual(results[0].structuredContent, { n: 1 });
  for (const r of results.slice(1)) assert.equal('structuredContent' in r, false);
  assert.deepEqual(results.map((r) => r.content[0].text), ['a', 'b', 'c', 'd', 'e']);
  const refused = await server.handle(request(9, 'no/such/method'));
  assert.deepEqual(Object.keys(refused.error).sort(), ['code', 'message']);
  assert.equal(refused.error.code, rpc.ERRORS.method);
});

test('a tool call sent without an id runs, and is not answered', async () => {
  let ran = 0;
  const tools = [{ name: 'count', title: 'c', description: 'd', inputSchema: { type: 'object' }, run: async () => { ran += 1; return { text: 'ok' }; } }];
  const server = rpc.createServer({ info: { name: 'x', version: '0' }, instructions: '', tools });
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'count', arguments: {} } }), null);
  assert.equal(await server.line(JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'count' } })), null);
  assert.equal(ran, 2);
  assert.equal((await server.handle(call(1, 'count', {}))).result.content[0].text, 'ok', 'with an id it is answered');
});

test('a failed command is told by what it said on standard error, an answer by what it said on standard output', () => {
  const both = { out: 'partial\n', err: 'broke\n' };
  assert.equal(result({ code: 2, ...both }, 'text').text, 'broke');
  assert.equal(result({ code: 3, ...both }, 'text').text, 'broke', 'any exit code but 0 and 1 is a failure');
  assert.equal(result({ code: 0, ...both }, 'text').text, 'partial');
  assert.equal(result({ code: 1, ...both }, 'text').text, 'partial\n(exit code 1: the command found something)');
  assert.equal(result({ code: 0, out: '', err: 'a note\n' }, 'text').text, 'a note', 'an answer with nothing on standard output has what was said on the other');
  assert.equal(result({ code: 2, out: 'only out\n', err: '' }, 'text').text, 'only out');
  assert.equal(result({ code: 0, out: '', err: '' }, 'text').text, '(nothing was printed)');
  assert.deepEqual([0, 1, 2, 3].map((code) => result({ code, out: 'x', err: 'y' }, 'text').isError), [false, false, true, true]);
});

test('json comes back as structured content only for an answer that is JSON, and only when json was asked for', () => {
  const ok = result({ code: 0, out: '{"a":1}\n', err: '' }, 'json');
  assert.deepEqual(ok.structured, { a: 1 });
  assert.equal(ok.text, '{"a":1}');
  assert.deepEqual(result({ code: 1, out: '{"findings":[]}\n', err: '' }, 'json').structured, { findings: [] }, 'exit code 1 is an answer too');
  const failed = result({ code: 2, out: '{"a":1}', err: 'no\n' }, 'json');
  assert.equal(failed.structured, undefined);
  assert.equal(failed.isError, true);
  assert.equal(failed.text, 'no');
  const plain = result({ code: 0, out: 'plain words\n', err: '' }, 'json');
  assert.equal(plain.structured, undefined);
  assert.equal(plain.text, 'plain words');
  assert.equal(result({ code: 0, out: '{"a":1}', err: '' }, 'text').structured, undefined, 'text was asked for');
});

test('a command that returns JSON on exit code 2 still reports its stderr in text', () => {
  const done = { code: 2, out: '{"playtest":{"outcome":"incomplete"}}', err: 'engine stopped\n' };
  assert.deepEqual(result(done, 'json', undefined, { jsonErrorCode: 2 }), {
    text: 'engine stopped', structured: { playtest: { outcome: 'incomplete' } }, isError: true, code: 2,
  });
  assert.deepEqual(result(done, 'text', undefined, { jsonErrorCode: 2 }), { text: 'engine stopped', isError: true, code: 2 });
});

test('a blank line in the input is not a request, and does not hold up the ones after it', async () => {
  const replies = await talk(['', request(1, 'ping'), '', request(2, 'ping'), '']);
  assert.deepEqual(replies.map((r) => r.id), [1, 2]);
  assert.ok(replies.every((r) => !r.error));
});

test('mcp --list names the tools without starting a server', async () => {
  const r = await runCli(['mcp', '--list']);
  assert.equal(r.code, 0);
  assert.equal(r.out.trim().split('\n').length, 10);
  assert.match(r.out, /^unslop_scan {2}Scan Godot code for mistakes$/m);
  assert.match(r.out, /^unslop_playtest {2}Inspect and test a Godot game flow$/m);
});

// ----- calling tools -----------------------------------------------------------------------------

test('a tool that is not there, or called with the wrong kind of arguments, is a protocol error that lists the tools', async () => {
  const unknown = await one(call(1, 'unslop_nothing', {}));
  assert.equal(unknown.error.code, -32602);
  assert.match(unknown.error.message, /unknown tool "unslop_nothing"\. The tools are unslop_version, unslop_scan/);
  assert.equal((await one(request(2, 'tools/call', {}))).error.code, -32602);
  assert.equal((await one(request(3, 'tools/call'))).error.code, -32602);
  assert.equal((await one(request(4, 'tools/call', { name: 'unslop_scan', arguments: ['x'] }))).error.code, -32602);
  assert.equal((await one(request(5, 'tools/call', { name: 7 }))).error.code, -32602);
});

test('a tool that breaks is a result the model can read, not a broken session', async () => {
  const broken = { name: 'broken', title: 'b', description: 'x', inputSchema: { type: 'object' }, async run() { throw new Error('the disk is on fire'); } };
  const ok = { name: 'ok', title: 'o', description: 'x', inputSchema: { type: 'object' }, async run() { return { text: 'still here', structured: { a: 1 } }; } };
  const out = await talk([call(1, 'broken', {}), call(2, 'ok', {}), call(3, 'ok')], { tools: [broken, ok] });
  assert.deepEqual(out[0].result, { content: [{ type: 'text', text: 'broken failed: the disk is on fire' }], isError: true });
  assert.deepEqual(out[1].result, { content: [{ type: 'text', text: 'still here' }], isError: false, structuredContent: { a: 1 } });
  assert.equal(out[2].result.content[0].text, 'still here', 'no arguments means none');
});

test('unslop_scan gives the terminal\'s own text, and the JSON document on request', async () => {
  const t = project({ 'player.gd': GODOT3, 'clean.gd': 'extends Node\n' });
  try {
    const plain = await one(call(1, 'unslop_scan', { project: t.root }));
    assert.equal(plain.result.isError, false);
    assert.match(text(plain), /^Checking against Godot 4\.2 \(from project\.godot\)\./);
    assert.match(text(plain), /player\.gd\n +1:9 +error +V001 /);
    assert.equal(plain.result.structuredContent, undefined);

    const json = await one(call(2, 'unslop_scan', { project: t.root, format: 'json' }));
    assert.equal(json.result.isError, false);
    const doc = json.result.structuredContent;
    assert.equal(doc.tool, 'unslop-godot');
    assert.deepEqual(doc.findings.map((f) => f.rule).sort(), ['V001', 'V005']);
    assert.deepEqual(JSON.parse(text(json)), doc, 'the text is the same document');

    const only = await one(call(3, 'unslop_scan', { project: t.root, format: 'json', only: ['V005'] }));
    assert.deepEqual(only.result.structuredContent.findings.map((f) => f.rule), ['V005']);
    const skipped = await one(call(4, 'unslop_scan', { project: t.root, format: 'json', skip: ['V001', 'V005'] }));
    assert.deepEqual(skipped.result.structuredContent.findings, []);
    const files = await one(call(5, 'unslop_scan', { project: t.root, format: 'json', files: ['clean.gd'] }));
    assert.deepEqual(files.result.structuredContent.findings, [], 'only the file that was named');
    const sure = await one(call(6, 'unslop_scan', { project: t.root, format: 'json', min_confidence: 'high', godot: '4.3' }));
    assert.equal(sure.result.structuredContent.target.godot, '4.3', 'the version can be asked for');
  } finally {
    t.cleanup();
  }
});

test('unslop_scan with short gives one line for each finding and nothing else, so a long scan costs a model little', async () => {
  const t = project({ 'player.gd': GODOT3, 'clean.gd': 'extends Node\n' });
  try {
    const short = await one(call(1, 'unslop_scan', { project: t.root, short: true }));
    assert.equal(short.result.isError, false);
    const lines = text(short).split('\n').filter(Boolean);
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^player\.gd:1:9: error V001 /);
    assert.ok(!/fix \[|why:/.test(text(short)), 'no fix lines and no reasons in the short form');
    assert.ok(text(short).length < text(await one(call(2, 'unslop_scan', { project: t.root }))).length);
  } finally {
    t.cleanup();
  }
});

test('a scan whose sheet is too long for one answer arrives as the list, within the budget, and says how to get the detail', async () => {
  const many = `extends Node2D\n\n${Array.from({ length: 400 }, (_, i) => `var c${i} = Color.red\n`).join('')}`;
  const t = project({ 'many.gd': many, 'small.gd': 'extends Node2D\n\nvar c = Color.red\n' });
  try {
    const sheet = (await runCli(['scan', t.root, '--no-color'])).out;
    assert.ok(sheet.length > LONG_SHEET, 'the sheet is longer than the budget');
    const reply = await one(call(1, 'unslop_scan', { project: t.root }));
    assert.equal(reply.result.isError, false);
    const answer = text(reply);
    assert.ok(answer.length <= LONG_SHEET, `the answer is ${answer.length} characters`);
    assert.match(answer, /^401 findings \(401 errors\) in 2 scripts\.\nThe full sheet is [\d,]+ characters, too long for one answer, so this is the list: one line for each finding, with no reasons and no fix lines\. Call unslop_scan again with files /);
    assert.match(answer, /\nmany\.gd:3:16: error V006 /);
    assert.ok(!/fix \[|why:/.test(answer), 'no fix lines and no reasons');
    const left = /\.\.\.and (\d+) more findings are not listed here\. Ask for part of the project with files\.$/.exec(answer);
    assert.ok(left, 'it counts what it leaves out');
    assert.equal(answer.split('\n').filter((l) => /^(many|small)\.gd:\d+:\d+: error V006 /.test(l)).length + Number(left[1]), 401, 'listed plus left out is every finding');

    const part = await one(call(2, 'unslop_scan', { project: t.root, files: ['small.gd'] }));
    assert.match(text(part), /fix \[auto\]/, 'the part that fits is the whole sheet, with its fix lines');
    assert.ok(!/too long for one answer/.test(text(part)));
    const asked = await one(call(3, 'unslop_scan', { project: t.root, short: true }));
    assert.ok(!/too long for one answer/.test(text(asked)), 'a list that was asked for needs no note');
    const json = await one(call(4, 'unslop_scan', { project: t.root, format: 'json' }));
    assert.equal(json.result.structuredContent.findings.length, 401, 'a document for a program is never cut');
  } finally {
    t.cleanup();
  }
});

test('a text answer that prints shell commands ends with the line that turns them into calls; an answer with none, or in JSON, has no such line', async () => {
  const t = project();
  try {
    const plain = await one(call(1, 'unslop_scan', { project: t.root }));
    assert.match(text(plain), /\nThe commands above are calls here, not shell lines: scan is unslop_scan; fix --dry-run is unslop_fix;/);
    assert.match(text(plain), /restore, backup and init have no tool: ask the person to run them\.$/);
    assert.match(text(plain), /^Checking against Godot 4\.2/m, 'the answer itself comes first');
    const short = await one(call(2, 'unslop_scan', { project: t.root, short: true }));
    assert.ok(!/not shell lines/.test(text(short)), 'the short list prints no command');
    const json = await one(call(3, 'unslop_scan', { project: t.root, format: 'json' }));
    assert.ok(!/not shell lines/.test(text(json)), 'a document is data');
  } finally {
    t.cleanup();
  }
});

test('an argument the tool does not take is refused before anything runs, and the answer names the ones it takes', async () => {
  const t = project();
  try {
    // `path` is what the command line calls the folder: a model reaches for it, and the folder it was given must not be ignored.
    const wrong = await one(call(1, 'unslop_fix', { path: t.root, apply: true, backup: true }));
    assert.equal(wrong.result.isError, true);
    assert.match(text(wrong), /^unknown argument "path": unslop_fix takes project, files, only, skip, tier, apply, backup, godot, format\. The folder goes in project\. Nothing was run\.$/);
    assert.equal(readFileSync(join(t.root, 'player.gd'), 'utf8'), GODOT3, 'nothing was written');
    assert.ok(!existsSync(join(t.root, '.unslop')), 'and no backup or note was made');

    for (const [name, args] of [['unslop_scan', { projekt: t.root }], ['unslop_version', { project: t.root, bogus: 1 }], ['unslop_lookup', { name: 'Node2D', path: t.root }], ['unslop_report', { path: t.root }], ['unslop_explain', { rule: 'V001', file: 'x' }]]) {
      const said = await one(call(2, name, args));
      assert.equal(said.result.isError, true, name);
      assert.match(text(said), new RegExp(`^unknown arguments? .*: ${name} takes .*Nothing was run\\.$`), name);
    }
    const two = await one(call(3, 'unslop_scan', { project: t.root, a: 1, b: 2 }));
    assert.match(text(two), /^unknown arguments "a", "b": unslop_scan takes /);
    assert.ok(!existsSync(join(t.root, '.unslop')), 'a refused call leaves no trace in the project');
  } finally {
    t.cleanup();
  }
});

test('a fix that writes says which project it changed on its first line, so the folder the server started in is never a surprise', async () => {
  const t = project({ 'player.gd': GODOT3, 'enemy.gd': GODOT3 });
  try {
    const applied = await one(call(1, 'unslop_fix', { project: t.root, files: ['player.gd'], apply: true, backup: true }));
    assert.equal(applied.result.isError, false);
    assert.equal(text(applied).split('\n')[0], `Project: ${t.root}`);
    const dry = await one(call(2, 'unslop_fix', { project: t.root }));
    assert.ok(!text(dry).startsWith('Project:'), 'a preview writes nothing and says nothing about where');
    const inFile = await one(call(3, 'unslop_fix', { project: join(t.root, 'enemy.gd'), apply: true, backup: true }));
    assert.equal(text(inFile).split('\n')[0], `Project: ${t.root}`, 'a file in the project names the project, not the file');
  } finally {
    t.cleanup();
  }
});

test('a fix that wrote nothing does not open with the line that says a project was changed', async () => {
  const t = project({ 'player.gd': 'extends Node\n\nfunc _ready():\n\tpass\n' });
  try {
    const none = await one(call(1, 'unslop_fix', { project: t.root, apply: true, backup: true }));
    assert.equal(none.result.isError, false);
    assert.match(text(none), /^No safe fixes to make against Godot 4\.2\./, 'the first line is the answer');
    assert.doesNotMatch(text(none), /^Project:/m);
    assert.ok(!existsSync(join(t.root, '.unslop', 'backups')), 'and no backup was made for it');
  } finally {
    t.cleanup();
  }
});

test('a scan that finds mistakes is an answer, not an error; a folder with no project is an error', async () => {
  const t = project();
  const empty = mkdtempSync(join(tmpdir(), 'unslop-mcp-empty-'));
  try {
    const found = await one(call(1, 'unslop_scan', { project: t.root }));
    assert.equal(found.result.isError, false, 'the --fail-on never flag keeps the exit code at 0');
    const none = await one(call(2, 'unslop_scan', { project: empty }));
    assert.equal(none.result.isError, true);
    assert.match(text(none), /no project\.godot/i);
  } finally {
    rmSync(empty, { recursive: true, force: true });
    t.cleanup();
  }
});

test('unslop_lookup says whether a name exists, and asks for the name when it is missing', async () => {
  const t = project();
  try {
    const found = await one(call(1, 'unslop_lookup', { name: 'move_and_slide', project: t.root }));
    assert.equal(found.result.isError, false);
    assert.match(text(found), /^Godot 4\.2\n\nmove_and_slide is a member of CharacterBody3D, CharacterBody2D in Godot 4\.2/);
    const missing = await one(call(2, 'unslop_lookup', { project: t.root }));
    assert.equal(missing.result.isError, true);
    assert.equal(text(missing), 'name is needed: the Godot class, member or annotation to look up.');
    assert.equal((await one(call(3, 'unslop_lookup', { name: '   ' }))).result.isError, true);
    const older = await one(call(4, 'unslop_lookup', { name: 'Node.process_physics_priority', project: t.root, godot: '4.0' }));
    assert.match(text(older), /^Godot 4\.0/);
  } finally {
    t.cleanup();
  }
});

test('unslop_explain gives the rule\'s page; an unknown rule is an error that says what to do', async () => {
  const good = await one(call(1, 'unslop_explain', { rule: 'V001' }));
  assert.equal(good.result.isError, false);
  assert.match(text(good), /^V001 {2}Godot 3 class or built-in type name\nerror, confidence high/);
  assert.match(text(good), /Why it breaks:/);
  const bad = await one(call(2, 'unslop_explain', { rule: 'Z999' }));
  assert.equal(bad.result.isError, true);
  assert.match(text(bad), /no rule called Z999/);
  assert.match(text(await one(call(3, 'unslop_explain', {}))), /^rule or message is needed: a rule id such as V013, or the text Godot printed\.$/);
});

test('unslop_explain reads what Godot printed: one message or a log, with the line of code when it has the project', async () => {
  const t = project({ 'spawner.gd': 'extends Node\n\nfunc spawn():\n\tvar s = PackedScene.new()\n\treturn s.instance()\n' });
  const message = "SCRIPT ERROR: Invalid call. Nonexistent function 'instance' in base 'PackedScene'.\n          at: spawn (res://spawner.gd:5)\n";
  try {
    const found = await one(call(1, 'unslop_explain', { message, project: t.root }));
    assert.equal(found.result.isError, false);
    assert.match(text(found), /^Godot 4\.2 \(from project\.godot\)\n\n1\. The object has no such function\n/);
    assert.match(text(found), /\n {10}current line: return s\.instance\(\)\n/);
    assert.match(text(found), /scan --only V003/);
    const json = await one(call(2, 'unslop_explain', { message, project: t.root, format: 'json' }));
    assert.equal(json.result.structuredContent.messages[0].kind, 'no-such-method');
    assert.equal(json.result.structuredContent.messages[0].code, 'return s.instance()');
    const nothing = await one(call(3, 'unslop_explain', { message: 'what does this mean' }));
    assert.equal(nothing.result.isError, false, 'a text the tool does not know is an answer, not a failure');
    assert.match(text(nothing), /^Nothing that the tool knows\./);
    assert.match(text(nothing), /\(exit code 1: nothing in the text is a message the tool knows\)$/);
    const both = await one(call(4, 'unslop_explain', { rule: 'V001', message }));
    assert.equal(both.result.isError, true);
    assert.equal(text(both), 'Give a rule or a message, not both.');
    const huge = await one(call(5, 'unslop_explain', { message: `ERROR: ${'x'.repeat(2_000_001)}` }));
    assert.equal(huge.result.isError, true);
    assert.match(text(huge), /^The message is longer than 2000000 characters\./);
  } finally {
    t.cleanup();
  }
});

test('unslop_explain never reads a file or standard input because of what the message says', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-mcp-explain-'));
  try {
    const secret = join(dir, 'secret.log');
    writeFileSync(secret, 'ERROR: Can\'t take value from empty array.\n');
    // Texts that the command line would take as options: a file to read, standard input (which is the protocol), another project.
    const sneaky = [`--log=${secret}`, `--log ${secret}`, `  --log=${secret}`, '-', '--', `--project=${dir}`, '-- Debugger --'];
    for (const [i, message] of sneaky.entries()) {
      const reply = await one(call(i + 1, 'unslop_explain', { message }));
      assert.equal(reply.result.isError, false, message);
      assert.doesNotMatch(text(reply), /empty array/, `${message} read the file`);
      assert.match(text(reply), /^Nothing that the tool knows\./, message);
    }
    const ignored = await one(call(20, 'unslop_explain', { log: secret }));
    assert.equal(ignored.result.isError, true, 'a file name is not an argument');
    assert.match(text(ignored), /^unknown argument "log": unslop_explain takes rule, message, project, godot, format\./, 'the call is refused and says so, instead of being read without it');
    assert.match(text(await one(call(21, 'unslop_explain', {}))), /^rule or message is needed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unslop_version names the target from project.godot and the binaries found', async () => {
  const t = project();
  try {
    const plain = await one(call(1, 'unslop_version', { project: t.root }));
    assert.match(text(plain), /^unslop-godot \d+\.\d+\.\d+\n\nproject +fixture +/);
    assert.match(text(plain), /target +Godot 4\.2 +\(from project\.godot/);
    const json = await one(call(2, 'unslop_version', { project: t.root, format: 'json' }));
    assert.equal(json.result.structuredContent.tool, 'unslop-godot');
    assert.equal(json.result.structuredContent.project.target, '4.2');
    assert.ok(Array.isArray(json.result.structuredContent.binaries));
  } finally {
    t.cleanup();
  }
});

test('a refusal to write is in the words of a tool call, whether git is missing or the tree is dirty', async () => {
  const { refusalMessage } = await lib('fix/apply.mjs');
  for (const reason of ['dirty', 'no-git']) {
    const said = result({ code: 2, out: '', err: `Nothing was written. ${refusalMessage({ reason })}\n` }, 'text');
    assert.equal(said.isError, true);
    assert.match(said.text, /[Cc]all this tool again with backup set to true/, reason);
    assert.ok(!/--backup|--allow-dirty/.test(said.text), `${reason}: no command line flags in a tool answer`);
  }
});

test('unslop_fix shows the diff and writes nothing unless apply is true; a folder with no undo needs backup', async () => {
  const t = project();
  try {
    const dry = await one(call(1, 'unslop_fix', { project: t.root }));
    assert.equal(dry.result.isError, false);
    assert.match(text(dry), /-extends KinematicBody2D\n\+extends CharacterBody2D/);
    assert.match(text(dry), /Dry run: 1 fix in 1 file would change\. Nothing was written\./);
    assert.equal(readFileSync(join(t.root, 'player.gd'), 'utf8'), GODOT3);

    const refused = await one(call(2, 'unslop_fix', { project: t.root, apply: true }));
    assert.equal(refused.result.isError, true);
    assert.match(text(refused), /Nothing was written\. This folder is not under git/);
    assert.match(text(refused), /Call this tool again with backup set to true/, 'in the words of a tool call');
    assert.ok(!/--backup|--allow-dirty/.test(text(refused)), 'no command line flags in a tool answer');
    assert.equal(readFileSync(join(t.root, 'player.gd'), 'utf8'), GODOT3);

    const applied = await one(call(3, 'unslop_fix', { project: t.root, apply: true, backup: true, only: ['V001'] }));
    assert.equal(applied.result.isError, false);
    assert.match(text(applied), /Fixed 1 finding in 1 file\./);
    assert.equal(readFileSync(join(t.root, 'player.gd'), 'utf8').split('\n')[0], 'extends CharacterBody2D');
    assert.ok(existsSync(join(t.root, '.unslop', 'backups')), 'the original is kept');
    assert.equal(readFileSync(join(t.root, 'player.gd'), 'utf8').includes('move_and_slide(v)'), true, 'only V001 was asked for');

    const json = await one(call(4, 'unslop_fix', { project: t.root, apply: true, backup: true, format: 'json', tier: 'auto' }));
    assert.equal(json.result.isError, false);
    assert.equal(json.result.structuredContent.dry_run, false);
    assert.ok(Array.isArray(json.result.structuredContent.applied));
  } finally {
    t.cleanup();
  }
});

test('unslop_report ends with the closing report and does not end the session when asked to keep it', async () => {
  const t = project();
  try {
    const kept = await one(call(1, 'unslop_report', { project: t.root, keep: true }));
    assert.equal(kept.result.isError, false);
    assert.match(text(kept), /^## unslop-godot report: fixture · target Godot 4\.2\n/);
    assert.match(text(kept), /\*\*Safe fixes not made yet \(1\)\*\*/, 'the rename the tool makes by itself is listed apart');
    assert.match(text(kept), /\*\*Needs you \(1\)\*\*/, 'and what is left is the one that needs a decision');
  } finally {
    t.cleanup();
  }
});

test('unslop_check runs a real engine on a copy: here a stand-in, and the project is untouched', { skip: !posix }, async () => {
  const t = project({ 'a.gd': 'extends Node\n\nfunc _ready():\n\tvar x := get_node("A").get_child(0)\n' });
  const bin = mkdtempSync(join(tmpdir(), 'unslop-mcp-bin-'));
  try {
    const godot = fakeGodot(bin, { output: 'SCRIPT ERROR: Parse Error: Cannot infer the type of "x" variable because the value doesn\'t have a set type.\n          at: GDScript::reload (res://a.gd:4)\n@@UNSLOP_UNLOADED@@ res://a.gd\n' });
    const before = readFileSync(join(t.root, 'a.gd'), 'utf8');
    const reply = await one(call(1, 'unslop_check', { project: t.root, binary: godot, timeout: 30 }));
    assert.equal(reply.result.isError, false, 'exit code 1 means it found something');
    assert.match(text(reply), /Godot 4\.2\.2 loaded the 1 script from a copy of the project\. Your files were not touched\./);
    assert.match(text(reply), /Cannot infer the type of "x"/);
    assert.match(text(reply), /\(exit code 1: the command found something\)$/);
    assert.equal(readFileSync(join(t.root, 'a.gd'), 'utf8'), before);
    const none = await one(call(2, 'unslop_check', { project: t.root, binary: join(bin, 'missing') }));
    assert.equal(none.result.isError, true);
  } finally {
    rmSync(bin, { recursive: true, force: true });
    resetEngineHealth();
    t.cleanup();
  }
});

test('unslop_probe passes its arguments on as the command takes them', { skip: !posix }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-mcp-probe-'));
  const game = join(dir, 'game');
  cpSync(LAB, game, { recursive: true });
  const engine = fakeProbeEngine(dir);
  Object.assign(process.env, engine.env);
  try {
    const reply = await one(call(1, 'unslop_probe', { project: game, binary: engine.path, scene: 'res://main.tscn', seconds: 2, fps: [24, 72], ticks: [20, 90], actions: 'move_right:0-2', track: ['Player', 'Enemy'], timeout: 20 }));
    assert.equal(reply.result.isError, false, text(reply));
    assert.match(text(reply), /Enemy/);
    const asked = readFileSync(engine.log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const runs = asked.filter((c) => c.argv.includes('--fixed-fps'));
    assert.deepEqual(runs.slice(0, 4).map((c) => c.argv[c.argv.indexOf('--fixed-fps') + 1]), ['24', '72', '60', '60'], 'the two frame rates asked for');
    assert.deepEqual(runs.slice(2, 4).map((c) => /physics_ticks_per_second=(\d+)/.exec(c.override)?.[1]), ['20', '90'], 'the two tick rates asked for');
    assert.ok(runs[0].argv.includes('actions=move_right:0-2'));
    assert.ok(runs[0].argv.some((a) => /^track=.*Player.*Enemy/.test(a)) || runs[0].argv.some((a) => /^track=/.test(a)), 'the nodes to follow are passed');
    assert.equal(runs[0].argv[runs[0].argv.indexOf('--') - 1], 'res://main.tscn');

    const json = await one(call(2, 'unslop_probe', { project: game, binary: engine.path, format: 'json' }));
    assert.equal(json.result.structuredContent.tool, 'unslop-godot');
    assert.ok(json.result.structuredContent.probe, 'the document has a probe section');
    const bad = await one(call(3, 'unslop_probe', { project: game, binary: engine.path, actions: 'nope:0-1' }));
    assert.equal(bad.result.isError, true);
    assert.match(text(bad), /no input action called "nope"/);
  } finally {
    for (const key of Object.keys(engine.env)) delete process.env[key];
    resetEngineHealth();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unslop_playtest rejects malformed input and arbitrary plan file arguments', async () => {
  const invalid = [
    [{ project: null }, /^project /],
    [{ godot: 4.2 }, /^godot /],
    [{ binary: 'bad\0path' }, /^binary /],
    [{ scene: ' ' }, /^scene /],
    [{ timeout: '60' }, /^timeout /],
    [{ timeout: 4.9 }, /^timeout /],
    [{ timeout: 601 }, /^timeout /],
    [{ format: 'yaml' }, /^format /],
    [{ steps: 'click Play' }, /steps needs an array/],
    [{ steps: [null] }, /step.*string/],
    [{ steps: [' '] }, /step.*string/],
    [{ steps: [`see ${'🎉'.repeat(255)}`] }, /512/],
    [{ steps: Array(65).fill('wait 1') }, /64/],
    [{ plan: 'plan.json' }, /unknown argument "plan"/],
  ];
  const replies = await talk(invalid.map(([args], index) => call(index + 1, 'unslop_playtest', args)));
  assert.equal(replies.length, invalid.length);
  for (const [index, reply] of replies.entries()) {
    assert.equal(reply.result.isError, true);
    assert.match(text(reply), invalid[index][1]);
  }
});

test('unslop_playtest exposes an incomplete run as a structured tool error when asked for JSON', { skip: !posix }, async (t) => {
  const game = project({ 'main.tscn': '[gd_scene format=3]\n\n[node name="Menu" type="Control"]\n' });
  t.after(game.cleanup);
  const bin = mkdtempSync(join(tmpdir(), 'unslop-mcp-playtest-'));
  t.after(() => {
    resetEngineHealth();
    rmSync(bin, { recursive: true, force: true });
  });
  const args = { project: game.root, scene: 'res://main.tscn', binary: fakeGodot(bin) };

  const json = await one(call(1, 'unslop_playtest', { ...args, format: 'json' }));
  assert.equal(json.result.isError, true);
  const doc = json.result.structuredContent;
  assert.equal(doc?.playtest.outcome, 'incomplete');
  assert.match(doc.playtest.notes[0], /stopped before the playtest finished/);
  assert.deepEqual(JSON.parse(text(json)), doc);

  const plain = await one(call(2, 'unslop_playtest', args));
  assert.equal(plain.result.isError, true);
  assert.match(text(plain), /^INCOMPLETE  No verdict\.$/m);
  assert.equal(plain.result.structuredContent, undefined);

  const missing = await one(call(3, 'unslop_playtest', { ...args, scene: 'res://missing.tscn', format: 'json' }));
  assert.equal(missing.result.isError, true);
  assert.match(text(missing), /res:\/\/missing\.tscn is not a scene of this project/);
  assert.equal(missing.result.structuredContent, undefined);
});

test('the tools are built fresh each time and none of them touches the network or a key', () => {
  const a = buildTools();
  const b = buildTools();
  assert.notEqual(a[0], b[0]);
  const source = readdirSync(join(FIXTURES, '..', '..', 'skills', 'unslop-godot', 'scripts', 'lib', 'mcp')).map((f) => readFileSync(join(FIXTURES, '..', '..', 'skills', 'unslop-godot', 'scripts', 'lib', 'mcp', f), 'utf8')).join('\n');
  assert.ok(!/process\.env|fetch\(|node:https?|node:net/.test(source), 'the MCP modules read no environment and open no connection');
});

test('started from a terminal the server says what it is and how to add it, and an agent that starts it hears nothing', async () => {
  const { io } = await lib('cli/io.mjs');
  const said = [];
  const savedErr = io.err;
  io.err = (text) => { said.push(String(text)); return true; };
  const terminal = Object.assign(new PassThrough(), { isTTY: true });
  const real = Object.getOwnPropertyDescriptor(process, 'stdin');
  Object.defineProperty(process, 'stdin', { value: terminal, configurable: true });
  try {
    const done = mcp([], { input: process.stdin, output: new PassThrough() });
    terminal.end();
    assert.equal(await done, 0);
    assert.equal(said.length, 1, said.join('|'));
    assert.match(said[0], /^unslop-godot mcp speaks the Model Context Protocol on standard input and output\. Add it to an agent's MCP settings as the command: node .+ mcp\n$/);

    said.length = 0;
    const piped = new PassThrough();
    piped.end();
    assert.equal(await mcp([], { input: piped, output: new PassThrough() }), 0);
    assert.deepEqual(said, [], 'a server that is not on the terminal prints nothing of its own');
  } finally {
    Object.defineProperty(process, 'stdin', real);
    io.err = savedErr;
  }
});

test('unslop_upgrade reports project-specific changes and leaves the session alone', async () => {
  const t = project({ 'old.gd': 'class_name Trail3D\nextends Node\n' });
  try {
    const args = { project: t.root, from: '4.7', to: '4.8', format: 'json' };
    const reply = await one(call(1, 'unslop_upgrade', args));
    assert.equal(reply.result.isError, false);
    const doc = JSON.parse(text(reply));
    assert.equal(doc.from.godot, '4.7');
    assert.equal(doc.engine, null);
    assert.deepEqual(doc.static.introduced.map((f) => f.rule), ['T027']);
    assert.equal(existsSync(join(t.root, '.unslop')), false);
    for (const bad of [{ to: null }, { from: 4.7 }, { project: ' ' }, { project: 1 }, { engine: 'yes' }, { to: '--engine' }, { apply: true }]) {
      const answer = await one(call(2, 'unslop_upgrade', { ...args, ...bad }));
      assert.equal(answer.result.isError, true);
    }
  } finally { t.cleanup(); }
});
