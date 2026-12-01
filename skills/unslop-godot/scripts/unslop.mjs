#!/usr/bin/env node
// unslop-godot: finds and fixes the mistakes AI models make in Godot projects.
// Zero dependencies. Run `node unslop.mjs --help`.

import { main } from './lib/cli/main.mjs';

// `unslop-godot scan | head` closes the pipe early. That is the reader's choice, not an error.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (err) => {
    if (err.code === 'EPIPE') process.exit(0);
    throw err;
  });
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (err) => {
    process.stderr.write(`unslop-godot: ${err?.message ?? err}\n`);
    process.exitCode = 2;
  },
);
