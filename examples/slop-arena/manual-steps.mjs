// Makes the hand edits that `fix` leaves to you, the ones listed under "manual" in expected.json.
//
//   node examples/slop-arena/manual-steps.mjs /tmp/slop-arena
//
// Run it on a copy of the demo after `fix --tier review`. Each edit must match exactly once,
// so a folder that is not that copy stops the run instead of being half edited.

import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

export function manualEdits() {
  return JSON.parse(readFileSync(join(HERE, 'expected.json'), 'utf8')).manual;
}

/** Make every edit in `root`. Reads all the files first and writes only when every edit fits. */
export function applyManualEdits(root, edits = manualEdits()) {
  const texts = new Map();
  for (const edit of edits) {
    const path = join(root, edit.file);
    let text = texts.get(path) ?? readFileSync(path, 'utf8');
    const at = text.indexOf(edit.find);
    if (at === -1 || text.indexOf(edit.find, at + 1) !== -1) {
      throw new Error(`${edit.file}: ${JSON.stringify(edit.find.slice(0, 60))} is not there exactly once. Is this a copy of the demo after \`fix --tier review\`?`);
    }
    text = text.slice(0, at) + edit.replace + text.slice(at + edit.find.length);
    texts.set(path, text);
  }
  for (const [path, text] of texts) writeFileSync(path, text);
  return edits.length;
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const root = process.argv[2];
  if (!root) {
    console.error('Usage: node examples/slop-arena/manual-steps.mjs <copy of the demo>');
    process.exit(2);
  }
  try {
    console.log(`Made ${applyManualEdits(resolve(root))} edits in ${resolve(root)}.`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
