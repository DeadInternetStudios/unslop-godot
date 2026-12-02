#!/usr/bin/env node
// Writes the files that make this repository a plugin for Claude Code and for Cursor, so the
// version and the hook commands are written once and cannot drift from the package:
//
//   .claude-plugin/plugin.json, .claude-plugin/marketplace.json
//   .cursor-plugin/plugin.json
//   hooks/hooks.json         Claude Code's hooks (the file it loads by default)
//   hooks/cursor-hooks.json  Cursor's hooks (the Cursor manifest points at this one)
//
// The commands and the reviewer agent are written by hand: commands/*.md, agents/*.md.
//
// Usage: node tools/build-plugin.mjs [--check]
// `--check` writes nothing and exits 1 when a file is out of date (the test suite does this).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeHooks, cursorHooks } from '../skills/unslop-godot/scripts/lib/init/init.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..');

const AUTHOR = { name: 'Dead Internet' };
const KEYWORDS = ['godot', 'gdscript', 'godot4', 'linter', 'code-review', 'vibe-coding', 'game-dev', 'agent-skills'];
const DESCRIPTION = 'Finds and fixes the mistakes AI assistants make in Godot 4 projects, checked against the project\'s own Godot version and, where a Godot binary exists, against the real engine. It repairs code; it does not write new features.';

/** The script, as a hook command writes it: quoted, because the folder may have spaces. */
export const PLUGIN_SCRIPT = '"${CLAUDE_PLUGIN_ROOT}/skills/unslop-godot/scripts/unslop.mjs"';

/** Every generated file, as `path -> text`, for this package version. */
export function buildPlugin(version) {
  const claude = claudeHooks(PLUGIN_SCRIPT);
  claude.SessionStart[0].hooks[0].timeout = 10;
  const files = {
    '.claude-plugin/plugin.json': {
      name: 'unslop-godot',
      version,
      description: DESCRIPTION,
      author: AUTHOR,
      license: 'MIT',
      keywords: KEYWORDS,
    },
    '.claude-plugin/marketplace.json': {
      name: 'unslop-godot',
      description: 'A skill that fixes the mistakes AI assistants make in Godot 4 projects.',
      owner: AUTHOR,
      plugins: [{ name: 'unslop-godot', source: './', description: DESCRIPTION, version, category: 'development', tags: ['godot', 'gdscript', 'linter'] }],
    },
    '.cursor-plugin/plugin.json': {
      name: 'unslop-godot',
      version,
      description: DESCRIPTION,
      author: AUTHOR,
      license: 'MIT',
      keywords: KEYWORDS,
      hooks: './hooks/cursor-hooks.json',
    },
    'hooks/hooks.json': {
      description: 'unslop-godot: tell the model which Godot version the project is for when a session starts, and scan each script it edits for mistakes that are certain.',
      hooks: claude,
    },
    'hooks/cursor-hooks.json': { version: 1, hooks: cursorHooks(PLUGIN_SCRIPT) },
  };
  return Object.fromEntries(Object.entries(files).map(([path, data]) => [path, `${JSON.stringify(data, null, 2)}\n`]));
}

export function packageVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
}

/** Paths whose text on disk differs from what `buildPlugin` makes. */
export function outOfDate(files = buildPlugin(packageVersion())) {
  return Object.entries(files).filter(([path, text]) => !existsSync(join(ROOT, path)) || readFileSync(join(ROOT, path), 'utf8') !== text).map(([path]) => path);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = buildPlugin(packageVersion());
  const stale = outOfDate(files);
  if (process.argv.includes('--check')) {
    if (stale.length) {
      console.error(`out of date: ${stale.join(', ')}\nrun: node tools/build-plugin.mjs`);
      process.exit(1);
    }
    console.log(`${Object.keys(files).length} plugin files are up to date`);
  } else {
    for (const path of stale) {
      mkdirSync(dirname(join(ROOT, path)), { recursive: true });
      writeFileSync(join(ROOT, path), files[path]);
      console.log(`wrote ${path}`);
    }
    if (!stale.length) console.log('nothing to write: the plugin files are up to date');
  }
}
