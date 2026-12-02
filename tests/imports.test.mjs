// The skill needs nothing installed. Every import is a Node built-in or a file inside the skill folder,
// and the repository has no dependencies either, so `npm test` works on a clean clone with no `npm install`.

import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { ROOT, SKILL } from './helpers.mjs';

const SOURCE = /\.(mjs|js|cjs)$/;
const SKIP = new Set(['node_modules', '.git', '.godot', '.unslop', '.100x', 'dist']);

// After one of these a slash starts a regular expression; after any other word, or a closing bracket, it divides.
const REGEX_AFTER = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);

/**
 * The code of a JavaScript source as tokens: words, single characters of punctuation and plain strings.
 * Comments, template text and regular expressions are left out, so text that only looks like an import
 * (a Swift snippet in a template, a line in a comment, a quote inside a pattern) is not read as one.
 */
function tokens(source) {
  const out = [];
  const n = source.length;
  let i = source.startsWith('#!') ? source.indexOf('\n') : 0;
  if (i === -1) return out;
  const isWord = (c) => /[\w$]/.test(c);

  const readString = (quote) => {
    let v = '';
    i++;
    while (i < n && source[i] !== quote && source[i] !== '\n') {
      if (source[i] === '\\') { v += source[i + 1] ?? ''; i += 2; } else v += source[i++];
    }
    i++;
    return v;
  };
  const skipRegex = () => {
    let inClass = false;
    i++;
    while (i < n && source[i] !== '\n') {
      const c = source[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) { i++; break; }
      i++;
    }
    while (i < n && isWord(source[i])) i++;
  };
  const skipTemplate = () => {
    i++;
    while (i < n && source[i] !== '`') {
      if (source[i] === '\\') i += 2;
      else if (source[i] === '$' && source[i + 1] === '{') { i += 2; run(true); } else i++;
    }
    i++;
  };
  function run(inTemplate) {
    let depth = 0;
    while (i < n) {
      const c = source[i];
      if (c === '/' && source[i + 1] === '/') { while (i < n && source[i] !== '\n') i++; continue; }
      if (c === '/' && source[i + 1] === '*') { const end = source.indexOf('*/', i + 2); i = end === -1 ? n : end + 2; continue; }
      if (c === "'" || c === '"') { out.push({ t: 'str', v: readString(c) }); continue; }
      if (c === '`') { skipTemplate(); out.push({ t: 'tpl' }); continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (isWord(c)) {
        let j = i;
        while (j < n && isWord(source[j])) j++;
        out.push({ t: 'word', v: source.slice(i, j) });
        i = j;
        continue;
      }
      if (c === '/') {
        const prev = out[out.length - 1];
        const divides = prev && (prev.t === 'str' || prev.t === 'tpl' || prev.t === 're' || (prev.t === 'word' && !REGEX_AFTER.has(prev.v)) || (prev.t === 'punct' && [')', ']', '}'].includes(prev.v)));
        if (!divides) { skipRegex(); out.push({ t: 're' }); continue; }
      }
      if (inTemplate && c === '}' && depth === 0) { i++; return; }
      if (inTemplate && c === '{') depth++;
      if (inTemplate && c === '}') depth--;
      out.push({ t: 'punct', v: c });
      i++;
    }
  }
  run(false);
  return out;
}

/** Every module a source file names with a literal: static imports, re-exports, `import()` and `require()`. */
function specifiersOf(source) {
  const toks = tokens(source);
  const at = (k) => toks[k] ?? {};
  const found = new Set();
  toks.forEach((tok, k) => {
    if (tok.t !== 'word' || (at(k - 1).t === 'punct' && at(k - 1).v === '.')) return;
    const call = at(k + 1).v === '(' && at(k + 2).t === 'str' && at(k + 3).v === ')';
    if ((tok.v === 'require' || tok.v === 'import') && call) found.add(at(k + 2).v);
    else if (tok.v === 'import' && at(k + 1).t === 'str') found.add(at(k + 1).v);
    else if (tok.v === 'import' || tok.v === 'export') {
      let j = k + 1;
      while ((at(j).t === 'word' && at(j).v !== 'from') || (at(j).t === 'punct' && '{},*'.includes(at(j).v))) j++;
      if (at(j).v === 'from' && at(j + 1).t === 'str') found.add(at(j + 1).v);
    }
  });
  return [...found];
}

/** Why `spec`, imported by `file`, would not work on a machine with nothing installed; null when it is fine. */
function problemWith(spec, file, home) {
  if (spec.startsWith('.')) {
    const target = resolve(dirname(file), spec);
    const inside = target === home || target.startsWith(home + sep);
    return inside ? null : `${spec} reaches outside the folder`;
  }
  if (isBuiltin(spec)) return null;
  return `${spec} is not a Node built-in`;
}

function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    if (lstatSync(full).isSymbolicLink()) continue; // .agents/skills and .claude/skills link to the one copy
    if (statSync(full).isDirectory()) sources(full, out);
    else if (SOURCE.test(name)) out.push(full);
  }
  return out;
}

/** One line per import in `dir` that needs something installed or leaves `home`, named from `base`. */
function offenders(dir, home, base = ROOT) {
  const list = [];
  for (const file of sources(dir)) {
    for (const spec of specifiersOf(readFileSync(file, 'utf8'))) {
      const why = problemWith(spec, file, home);
      if (why) list.push(`${relative(base, file).split(sep).join('/')}: ${why}`);
    }
  }
  return list;
}

test('the skill imports Node built-ins and its own files, and nothing that has to be installed', () => {
  assert.deepEqual(offenders(SKILL, SKILL), []);
});

test('the rest of the repository imports built-ins and files of the repository', () => {
  assert.deepEqual(offenders(ROOT, ROOT), []);
});

test('package.json lists no dependencies, and the skill folder has no package or lock file of its own', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies']) {
    assert.equal(pkg[key], undefined, `package.json has ${key}`);
  }
  assert.deepEqual(readdirSync(SKILL).filter((n) => /^(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|node_modules)$/.test(n)), []);
});

test('the scanner reads every way of naming a module', () => {
  const source = [
    "import fs from 'node:fs';",
    "import { a, b as c } from './x.mjs';",
    "import './side-effect.mjs';",
    "import * as all from 'left-pad';",
    "import first, { second } from 'both';",
    'import {',
    '  many,',
    '  lines,',
    "} from 'multi-line';",
    "export { c } from '../up.mjs';",
    "export * from 'other-thing';",
    "export * as ns from 'namespaced';",
    "const lazy = await import('dynamic-one');",
    "const old = require('required-one');",
  ].join('\n');
  assert.deepEqual(specifiersOf(source).sort(), ['../up.mjs', './side-effect.mjs', './x.mjs', 'both', 'dynamic-one', 'left-pad', 'multi-line', 'namespaced', 'node:fs', 'other-thing', 'required-one']);
});

test('text that only looks like an import is not one', () => {
  const source = [
    "// import nothing from 'a-comment';",
    '/* import nothing from "a-block"; */',
    '/**',
    ' * import nothing from "a-doc-line";',
    ' */',
    "const text = 'import nothing from a-string';",
    "const call = \"await import('in-a-string')\";",
    'const swift = `',
    'import Foundation',
    "import('in-a-template')",
    "${'import(\\'nested\\')'}",
    '`;',
    "const pattern = /import ['\"](.+)['\"]/g;",
    "const split = a / b; const again = c / d; const quote = \"'\";",
    "const key = { import: 1, export: 2 }; key.require('not-a-module'); key.import('nor-this');",
    'export const named = 1; export function f() {} export default class {}; export { named as other };',
    'const home = import.meta.url;',
  ].join('\n');
  assert.deepEqual(specifiersOf(source), []);
});

test('a shebang line and a division before a real import do not hide it', () => {
  assert.deepEqual(specifiersOf("#!/usr/bin/env node\nconst half = total / 2; const third = total / 3;\nimport x from 'hidden';\n"), ['hidden']);
  assert.deepEqual(specifiersOf("const t = `a ${b / c} d`;\nimport y from 'after-template';\n"), ['after-template']);
});

test('a package, a name that only looks built in, and a path out of the folder are refused; built-ins and own files are not', () => {
  const home = join(tmpdir(), 'skill-home');
  const file = join(home, 'scripts', 'a.mjs');
  assert.equal(problemWith('node:fs', file, home), null);
  assert.equal(problemWith('node:test', file, home), null);
  assert.equal(problemWith('fs/promises', file, home), null);
  assert.equal(problemWith('./lib/b.mjs', file, home), null);
  assert.equal(problemWith('../scripts/c.mjs', file, home), null);
  assert.equal(problemWith('left-pad', file, home), 'left-pad is not a Node built-in');
  assert.equal(problemWith('node:left-pad', file, home), 'node:left-pad is not a Node built-in');
  assert.equal(problemWith('../../tools/x.mjs', file, home), '../../tools/x.mjs reaches outside the folder');
});

test('a folder with a stray import is reported with the file that has it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unslop-imports-'));
  try {
    mkdirSync(join(dir, 'lib'));
    writeFileSync(join(dir, 'ok.mjs'), "import { readFileSync } from 'node:fs';\nimport './lib/x.mjs';\n");
    writeFileSync(join(dir, 'lib', 'x.mjs'), "import chalk from 'chalk';\nimport '../../outside.mjs';\n");
    assert.deepEqual(offenders(dir, dir, dir), ['lib/x.mjs: chalk is not a Node built-in', 'lib/x.mjs: ../../outside.mjs reaches outside the folder']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
