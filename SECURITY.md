# Security

## Report a problem

Use "Report a vulnerability" on the Security tab of the repository, which opens a private report. If the repository has not turned that on, write to deadinternet@fastmail.com. Please do not open a public issue for a security problem.

Say which command you ran, what you expected and what happened. A project folder that triggers it is the best report.

## What the tool does on your machine

| Command | Reads | Writes | Starts |
|---|---|---|---|
| `explain`, `lookup`, `rules`, `facts` | bundled facts and, where applicable, project files or a supplied log | nothing | nothing |
| `scan`, `report` | the project's files | `.unslop/state.json` in the project | nothing (`scan --changed` runs `git`) |
| `fix` | the same | the files it fixes, `.unslop/state.json`, and `.unslop/backups/` | `git`, to see whether the tree is clean |
| `backup`, `restore` | the files a fix may change, or a backup | `.unslop/backups/`, or the files put back | nothing |
| `new` | the bundled Raincut starter | the chosen new or empty folder, unless `--dry-run` is set | nothing |
| `playtest` | a copy of the project and an optional plan file | a temporary copy, deleted afterwards | a Godot 4 engine, headless, on the copy |
| `check`, `probe` | a copy of the project | a temporary copy, deleted afterwards, and `.unslop/state.json` | one Godot engine, headless, on the copy |
| `upgrade` | project files and bundled facts for both releases | nothing by default, two temporary copies with `--engine` | nothing by default, engine discovery and both matching stable engines with `--engine` |
| `version`, `doctor` | the folders where people usually keep Godot | nothing | each Godot binary it finds, once, with `--version`, and `doctor` also asks `git` |
| `init` | the project's settings and agent files | `.unslop.toml`, and for the agents you pick their settings, hooks and a copy of the skill, in the project or the git repository around it | nothing |
| `hook` | what the host sends on standard input | a small file in the host's plugin data folder, or the temp folder | nothing |
| `mcp` | what the host sends on standard input | what the commands above write | what the commands above start |

`.unslop/` has a `.gitignore` that ignores everything in it, itself included, so it never shows in `git status`. `UNSLOP_NO_STATE=1` stops the state file. The GitHub Action sets it.

The tool makes no network requests and needs no key or token. The maintainer tools in `tools/` do. They fetch the Godot source, a list of tags and release checksums from GitHub, and they are not part of the skill.

`fix` never writes to `addons/`, `.godot/`, `*.import`, `*.uid` or `project.godot`. It refuses to write when git shows uncommitted changes, unless you make a backup first or pass `--allow-dirty`. It checks the result after it writes, and puts the files back if the check fails.

`new` copies the bundled Raincut starter into a new or empty folder and refuses a nonempty destination. Use `--dry-run` to preview the copy without writing.

`init` puts `.unslop.toml` in the Godot project. It writes agent files at the enclosing Git root, or in the project when there is no repository. Use `--workspace` to choose another folder and `--dry-run` to see the paths before writing. `--copy --update` replaces a previously installed skill folder when the versions differ.

## What it does not protect you from

**Loading a project can run its code.** Godot compiles scripts when it loads them, and a script can run code at that point: a `@tool` script, a static variable, an autoload. `check`, `probe` and `playtest` start a real engine on a copy of the project, so they run that code. The copy, the headless flags, the timeout and the engine's own home folder protect your files from a mistake of ours. They are not a sandbox, and they do not stop code that someone wrote to do harm.

Use a trusted installation to run `scan` or `upgrade` without `--engine` on unfamiliar projects. Set `UNSLOP_NO_STATE=1` to prevent `scan` from writing a report session. Static `upgrade` always leaves the session alone.

**Check the configured executable before discovery.** `version`, `doctor`, `check`, `probe`, `playtest` and `upgrade --engine` can run the program named by `godot_path` in `.unslop.toml` with `--version`. Only run them when you trust the project and the configured program. Both engines used by `upgrade --engine` can execute project code.

**Temporary copies have limits.** Internal links resolve within the copy. A dangling link or a link outside the project in a copied directory stops the check. Folders marked with `.gdignore` are skipped except for files identified through literal paths in text resources. Dynamic paths and references inside binary resources can be missed.

**The MCP server does what the host asks.** It listens on standard input and output only, not on a network port. Its `unslop_fix` tool writes only when the host passes `apply: true`, and says so in its description. A host that lets a model call it with `apply` is giving the model write access to the project. Give it a project that is under git. `unslop_playtest` runs game code on a temporary copy through a trusted Godot executable. It can inspect visible controls and text or run ordered steps, but a successful input alone does not confirm the intended outcome.

**A report is text from a project.** File names and code in the project show up in the output. The GitHub Action puts the report between `::stop-commands::` markers and escapes file names in annotations, so a file called `::error::x` stays text. Other tools that print a report into a log should do the same.

## Supply chain

- The skill and the repository have no dependencies, and a test fails when someone adds one.
- Every action in the workflows names a commit, and Dependabot proposes updates.
- The engine job downloads Godot from the official release page and checks the SHA-512 against the value kept in `tools/data/engines.json` before it runs the download.
- The workflow that opens pull requests for new Godot tags is the only one with write permission.
