// Standard input, which a hook and `explain -` read. A hook has a few seconds and must not wait on a
// host that keeps the pipe open. `explain -` reads a log that a running game may still be writing, and
// it must read to the end: stopping early would also end the game, which gets a closed pipe to write to.

import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { lib } from './helpers.mjs';

const { io } = await lib('cli/io.mjs');

const original = Object.getOwnPropertyDescriptor(process, 'stdin');
function useStdin(stream) {
  Object.defineProperty(process, 'stdin', { value: stream, configurable: true, enumerable: true, writable: true });
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('with a time limit, a pipe that stays open is read for that long, and what came is returned', async () => {
  const open = new PassThrough();
  useStdin(open);
  try {
    open.write('first\n');
    const started = Date.now();
    assert.equal(await io.in(60), 'first\n');
    assert.ok(Date.now() - started < 2000, 'it did not wait for the end of a pipe that has none');
  } finally {
    Object.defineProperty(process, 'stdin', original);
  }
});

test('without a limit, a pipe is read to its end, however long the writer takes', async () => {
  const slow = new PassThrough();
  useStdin(slow);
  try {
    const read = io.in(Infinity);
    slow.write('one\n');
    await pause(150);
    slow.write('two\n');
    await pause(150);
    slow.end('three\n');
    assert.equal(await read, 'one\ntwo\nthree\n');
  } finally {
    Object.defineProperty(process, 'stdin', original);
  }
});

test('a terminal has nothing to read, so nothing is waited for', async () => {
  const terminal = Object.assign(new PassThrough(), { isTTY: true });
  useStdin(terminal);
  try {
    assert.equal(await io.in(Infinity), '');
  } finally {
    Object.defineProperty(process, 'stdin', original);
  }
});
