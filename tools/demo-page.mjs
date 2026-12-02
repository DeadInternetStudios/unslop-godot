#!/usr/bin/env node
// Writes the page that a picture of a command's real output is taken from.
//
//   node tools/demo-page.mjs --text <capture> --command "<what was run>" [--out demo.html] [--head 40] [--tail 6] [--wrap]
//
// <capture> is the saved output of the command, with its colour codes (run it with --color to keep them).
// A long output keeps its first and last lines and says how many it left out. `100x shots demo.html` takes the picture.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cutMiddle, renderPage } from './lib/demo-page.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };

const textFile = flag('--text');
const command = flag('--command');
const out = resolve(flag('--out') ?? 'demo.html');
const head = Number(flag('--head') ?? 40);
const tail = Number(flag('--tail') ?? 6);
const wrap = has('--wrap');

if (!textFile || !command || args.length || !Number.isInteger(head) || !Number.isInteger(tail) || head < 1 || tail < 0) {
  console.error('usage: node tools/demo-page.mjs --text <capture> --command "<what was run>" [--out demo.html] [--head 40] [--tail 6] [--wrap]');
  process.exit(2);
}

const text = readFileSync(resolve(textFile), 'utf8');
writeFileSync(out, renderPage(text, { command, head, tail, wrap }));
const cut = cutMiddle(text, { head, tail });
console.log(`wrote ${out}: ${cut.shown} of ${cut.total} lines of the output`);
