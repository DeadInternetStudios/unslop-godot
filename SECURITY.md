# Security

## Report a problem

Use "Report a vulnerability" on the Security tab of the repository, which opens a private report. If the repository has not turned that on, write to deadinternet@fastmail.com. Please do not open a public issue for a security problem.

Say which command you ran, what you expected and what happened. A project folder that triggers it is the best report.

## What the tool does on your machine

| Command | Reads | Writes | Starts |
|---|---|---|---|
| `explain`, `lookup`, `rules`, `facts` | the facts that ship with the skill | nothing | nothing |
| `scan`, `report` | the project's files | `.unslop/state.json` in the project | nothing (`scan --changed` runs `git`) |
| `fix` | the same | the files it fixes, `.unslop/state.json`, and `.unslop/backups/` | `git`, to see whether the tree is clean |
| `backup`, `restore` | the files a fix may change, or a backup | `.unslop/backups/`, or the files put back | nothing |
| `check`, `probe` | a copy of the project | a temporary copy, deleted afterwards, and `.unslop/state.json` | one Godot engine, headless, on the copy |
| `version`, `doctor` | the folders where people usually keep Godot | nothing | each Godot binary it finds, once, with `--version`, and `doctor` also asks `git` |
| `init` | the project's settings and agent files | `.unslop.toml`, and for the agents you pick their settings, hooks and a copy of the skill, in the project or the git repository around it | nothing |
| `hook` | what the host sends on standard input | a small file in the host's plugin data folder, or the temp folder | nothing |
| `mcp` | what the host sends on standard input | what the commands above write | what the commands above start |

`.unslop/` has a `.gitignore` that ignores everything in it, itself included, so it never shows in `git status`. `UNSLOP_NO_STATE=1` stops the state file. The GitHub Action sets it.

The tool makes no network requests and needs no key or token. The maintainer tools in `tools/` do. They fetch the Godot source, a list of tags and release checksums from GitHub, and they are not part of the skill.

`fix` never writes to `addons/`, `.godot/`, `*.import`, `*.uid` or `project.godot`. It refuses to write when git shows uncommitted changes, unless you make a backup first or pass `--allow-dirty`. It checks the result after it writes, and puts the files back if the check fails.

`init` never touches your user-level settings. It only writes inside the project folder you name, and `--dry-run` shows what it would write.

## What it does not protect you from

**Loading a project can run its code.** Godot compiles scripts when it loads them, and a script can run code at that point: a `@tool` script, a static variable, an autoload. `check` and `probe` start a real engine on a copy of the project, so they run that code. The copy, the headless flags, the timeout and the engine's own home folder protect your files from a mistake of ours. They are not a sandbox, and they do not stop code that someone wrote to do harm.

Run `scan` first on a project you do not trust. It reads files and starts no engine. Set `UNSLOP_NO_STATE=1` as well if the folder must stay exactly as it is.

**The MCP server does what the host asks.** It listens on standard input and output only, not on a network port. Its `unslop_fix` tool writes only when the host passes `apply: true`, and says so in its description. A host that lets a model call it with `apply` is giving the model write access to the project. Give it a project that is under git.

**A report is text from a project.** File names and code in the project show up in the output. The GitHub Action puts the report between `::stop-commands::` markers and escapes file names in annotations, so a file called `::error::x` stays text. Other tools that print a report into a log should do the same.

## Supply chain

- The skill and the repository have no dependencies, and a test fails when someone adds one.
- Every action in the workflows names a commit, and Dependabot proposes updates.
- The engine job downloads Godot from the official release page and checks the SHA-512 against the value kept in `tools/data/engines.json` before it runs the download.
- The workflow that opens pull requests for new Godot tags is the only one with write permission.
