// The two releases can report the same diagnostic several times. Enumerate
// every pair of lists of length 0..2 over this alphabet. Equal letters mean
// the same issue by definition, independent of the comparison's key function.
import { difference } from '../skills/unslop-godot/scripts/lib/engine/upgrade.mjs';

const finding = { source: 'static', rule: 'A001', path: 'a.gd', line: 2, col: 3, end_line: 2, end_col: 8, severity: 'error', message: 'Unknown in 4.7' };
const engine = { ...finding, source: 'engine', col: null, end_col: null };
const alphabet = [
  ['a', finding],
  ['a', { ...finding, message: 'Unknown in 4.8' }],
  ['b', { ...finding, severity: 'warning' }],
  ['c', { ...finding, col: 4 }],
  ['d', { ...finding, end_col: 9 }],
  ['e', { ...finding, line: 3 }],
  ['f', { ...finding, path: 'b.gd' }],
  ['g', { ...finding, rule: 'A002' }],
  ['h', engine],
  ['h', { ...engine, rule: null }],
  ['i', { ...engine, message: 'Unknown in 4.8' }],
];
const labels = new Map(alphabet.map(([label, row]) => [row, label]));
const rows = [...labels.keys()];
const lists = [[], ...rows.map((a) => [a]), ...rows.flatMap((a) => rows.map((b) => [a, b]))];
const show = (list) => list.map((row) => labels.get(row)).join('') || 'empty';

// For each incoming occurrence, remove one matching old occurrence if possible.
// Compare the actual row objects so a retained message must come from the new side.
for (const before of lists) {
  for (const after of lists) {
    const old = before.slice();
    const expected = { existing: [], introduced: [] };
    for (const row of after) {
      const i = old.findIndex((other) => labels.get(row) === labels.get(other));
      if (i < 0) expected.introduced.push(row);
      else {
        old.splice(i, 1);
        expected.existing.push(row);
      }
    }
    const actual = difference(before, after);
    for (const [bucket, want] of Object.entries({ ...expected, no_longer_reported: old })) {
      const got = actual[bucket];
      // When old messages differ only in version wording, either occurrence
      // represents the same old issue. Its order among other issues is immaterial.
      const same = bucket === 'no_longer_reported'
        ? show(got).split('').sort().join('') === show(want).split('').sort().join('') && got.every((row) => before.includes(row))
        : got.length === want.length && got.every((row, i) => row === want[i]);
      if (!same) {
        console.error(`FAIL upgrade-occurrences before=${show(before)} after=${show(after)} ${bucket} expected=${show(want)} got=${show(got)}`);
        process.exit(1);
      }
    }
  }
}
console.log(`pass  upgrade-occurrences on ${lists.length ** 2} pairs of diagnostic lists, up to two entries per side`);
