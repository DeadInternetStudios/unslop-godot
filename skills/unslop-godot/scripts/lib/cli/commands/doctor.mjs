// `doctor`: is this machine ready, and what is wired up? It changes nothing and starts no engine
// except the quick `--version` question that `version` asks of each binary it finds.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FACTS_DIR } from '../../facts.mjs';
import { gitState, repoRoot } from '../../fix/git.mjs';
import { readUnslopConfig } from '../../project/unslop-config.mjs';
import { findProjectRoot, openProject } from '../../project/project.mjs';
import { findGodotBinaries, namedSkipSentences } from '../../engine/oracle.mjs';
import { binaryName, resolveVersions } from '../../version.mjs';
import { parseArgs } from '../args.mjs';
import { SPECS } from '../specs.mjs';
import { invocation, packageVersion } from '../context.mjs';
import { pluralize, useColor } from '../format.mjs';
import { io } from '../io.mjs';

const SKILL = join(DEFAULT_FACTS_DIR, '..');
const NEEDED_NODE = 20;

/** What `.claude/settings.json`, `.cursor/hooks.json` and the like say about this tool. */
export function wiredHosts(root) {
  const mentions = (rel) => {
    try {
      return /unslop/i.test(readFileSync(join(root, rel), 'utf8'));
    } catch {
      return false;
    }
  };
  const hosts = [];
  if (['.claude/settings.json', '.claude/settings.local.json'].some(mentions)) hosts.push('Claude Code');
  if (mentions('.cursor/hooks.json')) hosts.push('Cursor');
  return hosts;
}

/** The agent files that name this tool besides the hooks: a Cursor rule, a block in AGENTS.md, and the MCP entries. */
export function agentFiles(root) {
  const has = (rel, pattern) => {
    try {
      return pattern.test(readFileSync(join(root, rel), 'utf8'));
    } catch {
      return false;
    }
  };
  const found = [];
  if (existsSync(join(root, '.cursor', 'rules', 'unslop-godot.mdc'))) found.push('a Cursor rule');
  if (has('AGENTS.md', /<!-- unslop-godot:start -->/)) found.push('a block in AGENTS.md');
  const mcp = [['Claude Code', '.mcp.json', /"unslop-godot"/], ['Cursor', '.cursor/mcp.json', /"unslop-godot"/], ['Codex', '.codex/config.toml', /^\s*\[mcp_servers\.("?)unslop-godot\1\]/m]]
    .filter(([, rel, pattern]) => has(rel, pattern)).map(([name]) => name);
  if (mcp.length) found.push(`the MCP server for ${mcp.join(' and ')}`);
  return found;
}

const present = (...parts) => existsSync(join(SKILL, ...parts));

/** The checks as data: `{ name, status: 'ok' | 'warn' | 'fail' | 'info', detail }`. */
export function doctorChecks(args, start = process.cwd(), { node = process.versions.node } = {}) {
  const checks = [];
  const add = (name, status, detail) => checks.push({ name, status, detail });

  const major = Number(node.split('.')[0]);
  add('node', major >= NEEDED_NODE ? 'ok' : 'fail', `v${node}${major >= NEEDED_NODE ? '' : `. Version ${NEEDED_NODE} or later is needed.`}`);
  add('tool', 'ok', `unslop-godot ${packageVersion()}, run as: ${invocation()}`);

  try {
    const manifest = JSON.parse(readFileSync(join(DEFAULT_FACTS_DIR, 'manifest.json'), 'utf8'));
    const missing = ['symbols.json.gz', 'runtime.json', 'compat_classes.json', 'godot3.json.gz'].filter((f) => !existsSync(join(DEFAULT_FACTS_DIR, f)));
    add('facts', missing.length ? 'fail' : 'ok', missing.length
      ? `${missing.join(', ')} missing from ${DEFAULT_FACTS_DIR}. Run: node tools/build-facts.mjs`
      : `Godot ${manifest.versions[0].id} to ${manifest.versions.at(-1).id}, ${pluralize(manifest.versions.length, 'version')}, built by ${manifest.generator}`);
  } catch (err) {
    add('facts', 'fail', `cannot read facts/manifest.json: ${err.message}`);
  }

  add('probe script', present('scripts', 'probe', 'unslop_probe.gd') ? 'ok' : 'fail', present('scripts', 'probe', 'unslop_probe.gd') ? 'bundled, so probe can play a scene' : 'scripts/probe/unslop_probe.gd is missing, so probe cannot play a scene');
  const playtestScript = present('scripts', 'probe', 'unslop_playtest.gd');
  add('playtest script', playtestScript ? 'ok' : 'fail', playtestScript ? 'bundled, so playtest can inspect and play a scene' : 'scripts/probe/unslop_playtest.gd is missing, so playtest cannot run');
  const missingGame = ['project.godot', 'main.tscn', 'stage.tscn', 'shrine.plan', 'LICENSE']
    .filter((name) => !present('assets', 'raincut', name));
  add('starter', missingGame.length ? 'fail' : 'ok', missingGame.length
    ? `Raincut is missing ${missingGame.join(', ')}. Reinstall the complete skill.`
    : 'Raincut and its campaign plan are bundled');

  const root = findProjectRoot(args._[0] ?? args.opts.project ?? start);
  let project = null;
  if (!root) {
    add('project', 'info', 'no project.godot at or above here. Run it inside a Godot project, or name the folder.');
  } else {
    // A settings file that does not parse also stops the project from opening: say it once, as the settings problem it is.
    let config = null;
    let configProblem = null;
    try {
      config = readUnslopConfig(root);
    } catch (err) {
      configProblem = err.message;
    }
    if (configProblem) {
      add('project', 'info', `${root}: not read until the settings file is fixed`);
    } else {
      try {
        project = openProject(root, { godot: args.opts.godot });
        const files = `${pluralize(project.scripts.size, 'script')}, ${pluralize(project.scenes.size, 'scene')}`;
        add('project', 'ok', `${project.config.name ? `${project.config.name} at ` : ''}${root}: target Godot ${project.facts.target.label}, ${files}`);
      } catch (err) {
        add('project', 'fail', err.message);
      }
    }
    if (configProblem) add('config', 'fail', configProblem);
    else add('config', 'ok', config ? `.unslop.toml read: ${pluralize(config.ignore.length, 'ignored rule')}, hook ${config.hook}` : 'no .unslop.toml (the defaults apply)');
    const git = gitState(root);
    add('git', git.repo ? 'ok' : 'info', git.repo ? `the project is in a git repository${git.dirty ? ` with ${pluralize(git.files.length, 'changed file')}, so fix asks for a backup first` : ', clean: fix can write and git is the undo'}` : 'not in a git repository, or git is not installed: fix makes a backup first; scan --changed is not available');
    // init puts the agent files where the agent was started: the git repository, which can be above the project
    const places = [...new Set([root, repoRoot(root)].filter(Boolean))];
    const hosts = [...new Set(places.flatMap(wiredHosts))];
    add('agent hooks', 'info', hosts.length ? `${hosts.join(' and ')} run unslop-godot hooks in this project` : 'no agent hook in this project (init sets one up)');
    const extra = [...new Set(places.flatMap(agentFiles))];
    add('agent files', 'info', extra.length ? extra.join(', ') : 'none (init writes a Cursor rule and an AGENTS.md block, and with --mcp the MCP server entry)');
  }

  const named = args.opts.binary ?? project?.userConfig?.godotPath;
  const skipped = [];
  const binaries = findGodotBinaries({ explicit: named, search: !named, onSkip: (path, why) => skipped.push({ path, why }) });
  if (!binaries.length) {
    const namedSentences = namedSkipSentences(skipped);
    add('engine', 'warn', `no Godot binary found, so check, probe and playtest cannot run.${namedSentences.length ? ` ${namedSentences.join(' ')}` : ''} Set GODOT_BIN or pass --binary <path>. scan, fix and lookup work without one.`);
  } else {
    const found = resolveVersions({ project, binaries });
    const list = found.binaries.map(binaryName).join(', ');
    add('engine', found.chosen ? 'ok' : 'warn', `${pluralize(binaries.length, 'binary', 'binaries')}: ${list}. ${found.mismatch}`);
    for (const sentence of namedSkipSentences(skipped)) add('engine path', 'warn', sentence);
  }
  const cache = join(homedir(), '.cache', 'unslop-godot', 'godot');
  if (existsSync(cache)) add('engine cache', 'info', `${cache}: ${readdirSync(cache).filter((d) => !d.startsWith('.')).sort().join(', ') || 'empty'}`);
  return checks;
}

export function doctor(argv) {
  const args = parseArgs(argv, SPECS.doctor);
  const checks = doctorChecks(args);
  const failed = checks.some((c) => c.status === 'fail');
  if (args.opts.json) {
    io.out(`${JSON.stringify({ tool: 'unslop-godot', version: packageVersion(), ok: !failed, checks }, null, 2)}\n`);
    return failed ? 1 : 0;
  }
  const paint = useColor(process.stdout, args.opts);
  const code = { ok: 32, warn: 33, fail: 31, info: 2 };
  const tag = (status) => (paint ? `\u001b[${code[status]}m${status.padEnd(4)}\u001b[0m` : status.padEnd(4));
  const width = Math.max(...checks.map((c) => c.name.length));
  const lines = checks.map((c) => `${tag(c.status)}  ${c.name.padEnd(width)}  ${c.detail}`);
  const bad = checks.filter((c) => c.status === 'fail').length;
  const warn = checks.filter((c) => c.status === 'warn').length;
  lines.push('', bad ? `${pluralize(bad, 'problem')} to fix before the tool works as it should.` : warn ? 'Ready. Some things are not set up; they are listed above.' : 'Ready.');
  io.out(`${lines.join('\n')}\n`);
  return failed ? 1 : 0;
}
