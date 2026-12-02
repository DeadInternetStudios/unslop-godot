// `explain` with text from Godot instead of a rule id: what the message means and what to change.
//
//   unslop-godot explain "Invalid call. Nonexistent function 'instance' in base 'PackedScene'."
//   unslop-godot explain --log run.txt
//   godot --headless --path . 2>&1 | unslop-godot explain -
//
// The reading is decode/index.mjs. This file finds the text, the Godot version and the project, and
// says the result in a terminal's words or as one JSON document (docs/json.md).

import { readFileSync, statSync } from 'node:fs';
import { decodeText } from '../../decode/index.mjs';
import { Facts } from '../../facts.mjs';
import { snakeKeys } from '../../schema.mjs';
import { quickTarget } from '../context.mjs';
import { pluralize, wrapText } from '../format.mjs';
import { io } from '../io.mjs';

const WIDTH = 92;
const MAX_LOG_BYTES = 50 * 1024 * 1024;
const RULE_LIKE = /^(?:[A-Za-z]\d{3}|[A-Za-z0-9]*[*?][A-Za-z0-9*?]*)$/;

/**
 * Does `explain` hold text from Godot, and not rule ids? Returns where to read it, or null.
 * A word with a space in it is a message. Three words or more, one of which no rule id could be (a message
 * that the shell split), are one message. `--log <file>` and `-` name a file and standard input.
 */
export function decodeRequest(args) {
  const log = args.opts.log;
  const words = args._;
  const stdin = words.includes('-');
  const inline = words.filter((w) => w !== '-');
  if (log !== undefined) return { file: log === true ? '' : String(log), stdin, inline };
  if (stdin) return { file: null, stdin, inline };
  if (inline.some((w) => /\s/.test(w))) return { file: null, stdin: false, inline };
  if (inline.length >= 3 && inline.some((w) => !RULE_LIKE.test(w))) return { file: null, stdin: false, inline: [inline.join(' ')] };
  return null;
}

async function readInput(request) {
  const parts = [...request.inline];
  if (request.file !== null && request.file !== '-') {
    if (!request.file) throw new Error('--log needs a file: --log run.txt, or --log - for standard input');
    let size;
    try {
      size = statSync(request.file).size;
    } catch (err) {
      throw new Error(`cannot read ${request.file}: ${err.code === 'ENOENT' ? 'no such file' : err.message}`);
    }
    if (size > MAX_LOG_BYTES) throw new Error(`${request.file} is ${Math.round(size / 1048576)} MB. Give explain the end of it: tail -n 2000 ${request.file} | unslop-godot explain -`);
    parts.push(readFileSync(request.file, 'utf8'));
  }
  if (request.stdin || request.file === '-') {
    const text = await io.in(Infinity);
    if (!text.trim() && !parts.length) throw new Error('nothing came in on standard input. Pipe the log in: godot --headless --path . 2>&1 | unslop-godot explain -');
    if (text.length > MAX_LOG_BYTES) throw new Error(`more than ${MAX_LOG_BYTES / 1048576} MB came in on standard input. Give explain the end of the log: tail -n 2000 run.log | unslop-godot explain -`);
    parts.push(text);
  }
  return parts.join('\n');
}

const times = (n) => (n > 1 ? `  (${n} times)` : '');

/** A bullet whose wrapped lines hang under its first word. */
function bullet(text, indent) {
  return wrapText(text, WIDTH - indent.length - 2)
    .split('\n')
    .map((line, i) => `${indent}${i === 0 ? '- ' : '  '}${line}`)
    .join('\n');
}

function section(title, items, out) {
  if (!items.length) return;
  out.push(`   ${title}`);
  for (const item of items) out.push(bullet(item, '     '));
}

/** The result as a terminal shows it. */
export function decodedText(result, { heading, invoke }) {
  const out = [heading, ''];
  result.messages.forEach((m, i) => {
    out.push(`${i + 1}. ${m.title}${times(m.count)}`);
    out.push(wrapText(`Godot said: ${m.message}`, WIDTH, '   '));
    if (m.where) {
      out.push(`   Where: ${m.where.file}:${m.where.line}${m.where.function ? `, in ${m.where.function}()` : ''}`);
      if (m.code) out.push(`          ${m.code}`);
    }
    out.push(wrapText(m.means, WIDTH, '   '));
    for (const note of m.notes) out.push(wrapText(note, WIDTH, '   '));
    if (m.follows) out.push(wrapText(`This follows from message ${m.follows.message}. Fix that one first: this one often goes away with it.`, WIDTH, '   '));
    section('Usual causes:', m.cause, out);
    section('What to do:', m.fix, out);
    if (m.rules.length) out.push(wrapText(`The scan finds the same mistake in code: ${invoke} scan --only ${m.rules.map((r) => r.id).join(',')} (${m.rules.map((r) => r.title).join('; ')})`, WIDTH, '   '));
    out.push('');
  });
  if (result.unmatched.length) {
    out.push('Not recognised:');
    for (const u of result.unmatched) out.push(bullet(`${u.message.slice(0, 240)}${times(u.count)}`, '  '));
    out.push('', wrapText(`Nothing here explains these. ${invoke} scan may find the cause in the code, and ${invoke} lookup <name> says whether Godot has a function or class.`, WIDTH), '');
  }
  const kinds = new Set(result.messages.map((m) => m.kind)).size;
  const total = result.messages.reduce((n, m) => n + m.count, 0);
  const tail = [`${pluralize(total, 'message')} of ${pluralize(kinds, 'kind')}`];
  if (result.unmatched.length) tail.push(`${result.unmatched.length} not recognised`);
  out.push(wrapText(`${tail.join(', ')}.${result.messages.length > 1 ? ' Start with the first: later messages are often a result of earlier ones.' : ''}`, WIDTH));
  return out.join('\n');
}

/** The result as the document docs/json.md describes. */
export function decodedJson(result, facts, target) {
  return snakeKeys({
    godot: facts.target.label,
    godotFrom: target.source,
    entries: result.entries,
    ignored: result.ignored,
    messages: result.messages,
    unmatched: result.unmatched,
  });
}

export async function decode(args, request) {
  let text;
  try {
    text = await readInput(request);
  } catch (err) {
    io.err(`unslop-godot: ${err.message}\n`);
    return 2;
  }
  const target = quickTarget(args);
  const facts = Facts.load({ target: target.version ?? undefined });
  const result = decodeText(text, { facts, root: target.root });
  const found = result.messages.length > 0;
  if (args.opts.json) {
    io.out(`${JSON.stringify(decodedJson(result, facts, target), null, 2)}\n`);
    return found ? 0 : 1;
  }
  const invoke = 'unslop-godot';
  if (!found) {
    io.out(`${result.unmatched.length ? 'Nothing that the tool knows.' : 'Nothing in that text looks like a message from Godot.'}\n`);
    for (const u of result.unmatched) io.out(`  ${u.message.slice(0, 240)}\n`);
    const words = result.unmatched.length ? ' It knows a message by the words Godot prints, quotes included, so paste the whole message from the Output panel as it is.' : '';
    io.out(`\n${wrapText(`A message from Godot starts with ERROR:, SCRIPT ERROR: or WARNING:. ${invoke} lookup <name> says whether Godot has a function or class, and ${invoke} scan reads the code.${words}`, WIDTH)}\n`);
    return 1;
  }
  const note = facts.target.known === false ? ` (newer than the facts: answering for ${facts.target.nearest})` : '';
  const from = { none: ' (no project: the newest version)', flag: ' (from --godot)', 'project.godot': ' (from project.godot)' }[target.source] ?? '';
  io.out(`${decodedText(result, { heading: `Godot ${facts.target.label}${note}${from}`, invoke })}\n`);
  return 0;
}
