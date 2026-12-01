#!/usr/bin/env node
// unslop-godot: finds and fixes the mistakes AI models make in Godot projects.
// Zero dependencies. Run `node unslop.mjs --help`.

import { main } from './lib/cli/main.mjs';

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (err) => {
    process.stderr.write(`unslop-godot: ${err?.message ?? err}\n`);
    process.exitCode = 2;
  },
);
