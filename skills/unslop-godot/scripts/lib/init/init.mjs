// `init`: set a project up so that an agent uses this tool without being asked. It writes a few
// small files, never overwrites one, and a second run changes nothing:
//
//   .unslop.toml                       the project's settings, every line commented out but one
//   .agents/skills/unslop-godot        the skill itself, with --copy (so the setup can be committed)
//   .claude/skills/unslop-godot        a link to that copy, for Claude Code
//   .claude/settings.json              the two hooks, merged into what is already there
//   .cursor/hooks.json                 the same two hooks for Cursor, merged the same way
//   .cursor/rules/unslop-godot.mdc     a rule for Cursor, read when a Godot file is in play
//   AGENTS.md                          a marked block for Codex, added after what is there
//   .mcp.json, .cursor/mcp.json, .codex/config.toml   with --mcp: the entry that starts the MCP server
//
// A hook that points at this tool's own folder works on this machine only. With --copy the hooks
// point at the copy in the project, which is what a team commits.

import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_NAME } from '../project/unslop-config.mjs';
import { agentsBlock, cursorRule, mcpEntry, mergeBlock, mergeCodexToml, mergeMcpJson } from './agent-files.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SKILL_DIR = resolve(HERE, '..', '..', '..');
export const SKILL_NAME = 'unslop-godot';
const COPY_DIR = join('.agents', 'skills', SKILL_NAME);

export const TOML_TEMPLATE = `# unslop-godot settings for this project. Every line is optional.
# The Godot version comes from project.godot; set \`target\` only to override it.
# target = "4.3"
# ignore = ["S001", "S002"]           # rules to leave out
# paths_exclude = ["addons/**", "prototypes/**"]
# min_confidence = "medium"           # hide the less sure findings: high, medium, context, judgment
# fail_on = "error"                   # what makes scan exit 1: error, warning, advisory, never
# strict = false                      # check turns on the engine's typed-code warnings
# godot_path = "/path/to/Godot"       # the engine that check and probe use
hook = "on"                           # "off" stops the agent hook from scanning after an edit
`;

const readJson = (file) => {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? { data } : { problem: 'is not a JSON object' };
  } catch (err) {
    return err.code === 'ENOENT' ? { data: null } : { problem: `is not valid JSON (${err.message.slice(0, 60)})` };
  }
};

// The settings file is the user's own: write the new one beside it and move it into place, so an
// interrupted write never leaves half a file where their settings were.
const writeJson = (file, data) => {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.unslop-${process.pid}`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(temp, file);
};

const readText = (file) => {
  try {
    return { text: readFileSync(file, 'utf8') };
  } catch (err) {
    return err.code === 'ENOENT' ? { text: null } : { problem: `cannot be read (${err.code ?? err.message})` };
  }
};

const writeText = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.unslop-${process.pid}`;
  writeFileSync(temp, text);
  renameSync(temp, file);
};

/** Why `data.hooks` cannot be merged into, or null when it can. */
const hooksProblem = (data) => {
  const hooks = data?.hooks;
  if (hooks === undefined || (hooks && typeof hooks === 'object' && !Array.isArray(hooks))) return null;
  return 'has a "hooks" entry that is not an object';
};

const ours = (text) => /unslop\.mjs\\*"?\s+hook\s/.test(String(text));

/** The hooks Claude Code runs, as the `hooks` entry of .claude/settings.json. `script` is a shell word. */
export function claudeHooks(script) {
  return {
    SessionStart: [{ matcher: 'startup|resume|clear|compact', hooks: [{ type: 'command', command: `node ${script} hook session-start --host claude` }] }],
    PostToolUse: [{ matcher: 'Write|Edit|MultiEdit', hooks: [{ type: 'command', timeout: 20, command: `node ${script} hook post-edit --host claude` }] }],
  };
}

/** The hooks Cursor runs, as the `hooks` entry of .cursor/hooks.json. */
export function cursorHooks(script) {
  return {
    sessionStart: [{ command: `node ${script} hook session-start --host cursor`, timeout: 10 }],
    postToolUse: [{ command: `node ${script} hook post-edit --host cursor`, matcher: 'Write|StrReplace|EditNotebook', timeout: 20 }],
  };
}

/** Add `wanted` to `existing` hooks, event by event, unless one of ours is already there. Returns the new object and whether it changed. */
export function mergeHooks(existing, wanted) {
  const merged = { ...existing };
  let changed = false;
  for (const [event, entries] of Object.entries(wanted)) {
    const have = Array.isArray(merged[event]) ? merged[event] : [];
    const present = have.some((e) => ours(JSON.stringify(e)));
    if (present) {
      merged[event] = have;
    } else {
      merged[event] = [...have, ...entries];
      changed = true;
    }
  }
  return { hooks: merged, changed };
}

function version(skill) {
  try {
    return /^\s*version:\s*"?([\w.-]+)"?/m.exec(readFileSync(join(skill, 'SKILL.md'), 'utf8'))?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * @param project   { root }: the folder with project.godot
 * @param options   workspace (where .claude, .cursor, .codex and .agents go; default the project folder), claude, cursor, codex, mcp, copy,
 *                  update (replace an older copy), dryRun, script (the absolute path of unslop.mjs, to point the hooks at when there is no copy),
 *                  symlink (what makes the link for Claude Code; a copy is made when it throws, as it does on Windows without the right)
 * @returns an array of { path, action: 'created' | 'updated' | 'unchanged' | 'skipped' | 'would create' | 'would update', note }
 */
export function initProject(project, options = {}) {
  const { workspace = project.root, copy = false, update = false, dryRun = false, mcp = false, script = join(SKILL_DIR, 'scripts', 'unslop.mjs'), symlink = symlinkSync } = options;
  const root = project.root;
  const actions = [];
  const log = (path, action, note = '') => actions.push({ path: relative(workspace, path) || path, action, note });
  const done = (verb) => (dryRun ? `would ${verb}` : `${verb}d`);

  // 1. .unslop.toml
  const toml = join(root, CONFIG_NAME);
  if (existsSync(toml)) log(toml, 'unchanged', 'already there; it was not read or changed');
  else {
    if (!dryRun) writeFileSync(toml, TOML_TEMPLATE);
    log(toml, done('create'), 'every setting is commented out except the hook');
  }

  // 2. the skill, copied into the project
  const hasClaude = options.claude ?? existsSync(join(workspace, '.claude'));
  const hasCursor = options.cursor ?? existsSync(join(workspace, '.cursor'));
  const hasCodex = options.codex ?? (existsSync(join(workspace, '.codex')) || existsSync(join(workspace, 'AGENTS.md')));
  const copyPath = join(workspace, COPY_DIR);
  const inside = !relative(SKILL_DIR, resolve(copyPath)).startsWith('..') && !isAbsolute(relative(SKILL_DIR, resolve(copyPath)));
  let scriptWord;
  if (copy && inside) {
    log(copyPath, 'skipped', 'this is the skill itself; run init in a project, not in the tool\'s own folder');
    scriptWord = script;
  } else if (copy) {
    const mine = version(SKILL_DIR);
    const there = existsSync(copyPath) ? version(copyPath) : null;
    if (!existsSync(copyPath)) {
      if (!dryRun) {
        mkdirSync(dirname(copyPath), { recursive: true });
        cpSync(SKILL_DIR, copyPath, { recursive: true });
      }
      log(copyPath, done('create'), `the skill, version ${mine ?? 'unknown'}`);
    } else if (there === mine || !update) {
      log(copyPath, 'unchanged', there === mine ? `already the same version (${mine})` : `an older copy (${there ?? 'unknown'}) stays; init --copy --update replaces it with ${mine}`);
    } else {
      if (!dryRun) {
        rmSync(copyPath, { recursive: true, force: true });
        cpSync(SKILL_DIR, copyPath, { recursive: true });
      }
      log(copyPath, done('update'), `from ${there ?? 'unknown'} to ${mine}`);
    }
    const link = join(workspace, '.claude', 'skills', SKILL_NAME);
    if (hasClaude) {
      let present = false;
      try {
        present = !!lstatSync(link);
      } catch { /* not there */ }
      if (present) {
        let target = null;
        try {
          target = readlinkSync(link);
        } catch { /* a real folder */ }
        log(link, 'unchanged', target ? `a link to ${target}` : 'a folder is there already; it was left alone');
      } else if (dryRun) {
        log(link, 'would create', `a link to ${COPY_DIR}`);
      } else {
        mkdirSync(dirname(link), { recursive: true });
        const to = relative(dirname(link), copyPath);
        try {
          symlink(to, link, 'dir');
          log(link, 'created', `a link to ${COPY_DIR}`);
        } catch {
          cpSync(copyPath, link, { recursive: true });
          log(link, 'created', 'a copy (links are not allowed here)');
        }
      }
    }
    scriptWord = relative(workspace, join(copyPath, 'scripts', 'unslop.mjs')).split('\\').join('/');
  } else {
    scriptWord = script;
  }

  // 3. the hooks
  if (hasClaude) {
    const file = join(workspace, '.claude', 'settings.json');
    const read = readJson(file);
    const data = read.data;
    const problem = read.problem ?? hooksProblem(data);
    const word = copy ? `"$CLAUDE_PROJECT_DIR/${scriptWord}"` : `"${scriptWord}"`;
    if (problem) log(file, 'skipped', `it ${problem}, so it was not touched`);
    else {
      const { hooks, changed } = mergeHooks(data?.hooks ?? {}, claudeHooks(word));
      if (!changed) log(file, 'unchanged', 'the hooks are already there');
      else {
        if (!dryRun) writeJson(file, { ...(data ?? {}), hooks });
        log(file, data ? done('update') : done('create'), `SessionStart and PostToolUse hooks${copy ? '' : '; the path points at this machine, add --copy to commit the setup'}`);
      }
    }
  }
  if (hasCursor) {
    const file = join(workspace, '.cursor', 'hooks.json');
    const read = readJson(file);
    const data = read.data;
    const problem = read.problem ?? hooksProblem(data);
    const word = copy ? scriptWord : `"${scriptWord}"`;
    if (problem) log(file, 'skipped', `it ${problem}, so it was not touched`);
    else {
      const { hooks, changed } = mergeHooks(data?.hooks ?? {}, cursorHooks(word));
      if (!changed) log(file, 'unchanged', 'the hooks are already there');
      else {
        if (!dryRun) writeJson(file, { version: 1, ...(data ?? {}), hooks });
        log(file, data ? done('update') : done('create'), `sessionStart and postToolUse hooks${copy ? '' : '; the path points at this machine, add --copy to commit the setup'}`);
      }
    }
  }

  // 4. what the agent is told, and when
  const command = copy ? `node ${scriptWord}` : `node "${scriptWord}"`;
  const told = { skillPath: copy ? `${COPY_DIR.split(sep).join('/')}/SKILL.md` : null };
  if (hasCursor) {
    const file = join(workspace, '.cursor', 'rules', `${SKILL_NAME}.mdc`);
    if (existsSync(file)) log(file, 'unchanged', 'already there; it was left alone');
    else {
      if (!dryRun) writeText(file, cursorRule(command, told));
      log(file, done('create'), 'a rule for Cursor, read when a Godot file is in play');
    }
  }
  if (hasCodex) {
    const file = join(workspace, 'AGENTS.md');
    const read = readText(file);
    if (read.problem) log(file, 'skipped', `it ${read.problem}, so it was not touched`);
    else {
      const { text, changed } = mergeBlock(read.text, agentsBlock(command, told));
      if (!changed) log(file, 'unchanged', 'the unslop-godot block is there already');
      else {
        if (!dryRun) writeText(file, text);
        log(file, read.text === null ? done('create') : done('update'), read.text === null ? 'what Codex is told about Godot code' : 'a block was added at the end; the rest of the file was not touched');
      }
    }
  }

  // 5. the MCP server, when asked for
  if (mcp) {
    const jsonFile = (file, entry) => {
      const read = readJson(file);
      const merged = read.problem ? { problem: `it ${read.problem}` } : mergeMcpJson(read.data, entry);
      if (merged.problem) log(file, 'skipped', `${merged.problem}, so it was not touched`);
      else if (!merged.changed) log(file, 'unchanged', 'the unslop-godot server is there already');
      else {
        if (!dryRun) writeJson(file, merged.data);
        log(file, read.data ? done('update') : done('create'), 'the server that starts with "mcp"');
      }
    };
    if (hasClaude) jsonFile(join(workspace, '.mcp.json'), mcpEntry(scriptWord));
    if (hasCursor) jsonFile(join(workspace, '.cursor', 'mcp.json'), mcpEntry(copy ? `\${workspaceFolder}/${scriptWord}` : scriptWord));
    if (hasCodex) {
      const file = join(workspace, '.codex', 'config.toml');
      const read = readText(file);
      if (read.problem) log(file, 'skipped', `it ${read.problem}, so it was not touched`);
      else {
        const { text, changed } = mergeCodexToml(read.text, mcpEntry(scriptWord));
        if (!changed) log(file, 'unchanged', 'the unslop-godot server is there already');
        else {
          if (!dryRun) writeText(file, text);
          log(file, read.text === null ? done('create') : done('update'), 'the server that starts with "mcp"');
        }
      }
    }
  }
  return actions;
}
