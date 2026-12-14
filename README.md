# unslop-godot

Finds and fixes the mistakes AI assistants make in Godot code. It checks each claim against the Godot version your project uses, and it can ask a real Godot to confirm.

It repairs code. It does not write new features.

More and more people build Godot games by asking an AI to write the code, with little Godot knowledge of their own. The assistant mixes Godot 3 with Godot 4 and makes up methods. It adds a `* delta` the engine already applied. It connects a signal to a function that is not there. The game breaks in ways the person cannot read.

This tool reads the project for them. It says what is wrong, why it breaks and what to write instead.

It comes three ways. As a skill: a folder of instructions and scripts that an AI coding agent loads when you ask it about Godot. As a command line that anyone can run. And as an MCP server: a program that an agent app talks to when it has no terminal to run commands in. It needs Node 20 or newer and nothing else. A Godot program is optional.

## Try it

Get this repository onto your machine (clone it, or download it as a ZIP and unpack it) and open a terminal in its folder. Then:

```sh
node skills/unslop-godot/scripts/unslop.mjs scan examples/slop-arena
```

Then apply the safe fixes. `--dry-run` previews the diff; without it a copy of every file is kept first:

```sh
node skills/unslop-godot/scripts/unslop.mjs fix examples/slop-arena --dry-run
```

`examples/slop-arena` is a small game with 64 planted mistakes, written in the shapes AI assistants give them. The scan reads the files and starts no program. It opens with a head that counts what it found and says what each kind of fix means:

```
Checking against Godot 4.2 (from project.godot).

64 findings (39 errors, 21 warnings, 4 advisories) in 16 scripts, 21 scenes and 1 shader.
  18  fix [auto]    `fix` makes these on its own, and each is safe
  17  fix [review]  `fix --tier review` makes these. They change what the code does: read each diff
  25  fix [manual]  no patch: you make the change, and the fix line says how
   4  advisories    notes with no fix, listed last
Of these, 10 are (likely) and 2 are (context): a lead to read, not a verdict.
Start with the errors: they break the game, and some stop a script from loading at all. Warnings and advisories can wait.
To see the safe fixes as a diff before they are made: node skills/unslop-godot/scripts/unslop.mjs fix --dry-run examples/slop-arena
```

Below the head, each finding has its line, its fix and the reason it breaks. `--short` prints one line for each finding instead, like this one:

```
scripts/spider.gd:1:9: error V001 `KinematicBody2D` is the Godot 3 name; Godot 4 calls it `CharacterBody2D` (extends).
```

The scan keeps a note of the run in `.unslop/state.json`, which git ignores, and `UNSLOP_NO_STATE=1` stops that. To see what the safe fixes would change:

```sh
node skills/unslop-godot/scripts/unslop.mjs fix examples/slop-arena --dry-run
```

[`examples/slop-arena`](examples/slop-arena/README.md) walks through the whole demo, with the output of a real Godot next to it.

The same game after the safe fixes, running in Godot 4.2.2:

![Slop Arena after the safe fixes: the player in a cobblestone arena with crates, a health bar, Wave 1 and Score 0](examples/slop-arena/fixed-game.png)

In the rest of this file, `unslop` is shorthand for that command. To make it one in your terminal, paste this line once, from the root of this repository. It lasts until you close the terminal, and it works from any folder:

```sh
alias unslop="node \"$PWD/skills/unslop-godot/scripts/unslop.mjs\""
```

### The whole demo, from 64 mistakes to none

The demo is the same before and after on every run, so it is a fixed measure of the loop: scan, fix what is safe, fix what needs a look, make the edits only a person can make, then ask the engine.

| | before | after `fix --tier review` | after the 14 manual edits |
|---|---|---|---|
| findings | 64 (39 errors, 21 warnings, 4 advisories) | 29 (14 errors, 11 warnings, 4 advisories) | 15 (11 warnings, 4 advisories) |
| engine errors, Godot 4.2.2 | 15 | 8 | 0 |
| what is left | everything | 14 errors, each needing a name or a node only you can pick | 11 warnings and 4 advisories: judgments about how the game should feel or be built |

The fixes are 36 of the findings, on two passes, because one fix can expose another. The last 14 are listed in [`examples/slop-arena/README.md`](examples/slop-arena/README.md), each with the edit it takes. `npm test` re-runs the scan and holds it to the same 64.

## Use it with an agent

`skills/unslop-godot/` is the skill: `SKILL.md`, the scripts, the facts (what Godot has in each version, read from its source) and the reference pages. An agent that reads skills loads it when you ask it to check, review or fix Godot code. It also loads it when an error such as "Identifier not declared in the current scope" shows up. This repository is also a Claude Code and Cursor plugin: `.claude-plugin/` and `.cursor-plugin/` hold the manifests.

To set a project up, run `init` in the project folder. In a project that has `.claude/` and `.cursor/` folders, this is what it would do:

```sh
unslop init --copy --mcp --dry-run
```

```
would create  .unslop.toml  every setting is commented out except the hook
would create  .agents/skills/unslop-godot  the skill, version 0.2.0
would create  .claude/skills/unslop-godot  a link to .agents/skills/unslop-godot
would create  .claude/settings.json  SessionStart and PostToolUse hooks
would create  .cursor/hooks.json  sessionStart and postToolUse hooks
would create  .cursor/rules/unslop-godot.mdc  a rule for Cursor, read when a Godot file is in play
would create  .mcp.json  the server that starts with "mcp"
would create  .cursor/mcp.json  the server that starts with "mcp"
```

Take off `--dry-run` to write them. `--claude`, `--cursor` and `--codex` set up an agent whose folder is not there yet. The hooks tell the agent, right after it edits a file, about the mistakes the scan is sure of. `--copy` puts the skill inside the project, so everyone who clones the project has the same one. `--mcp` adds the server for a host that has no shell. `init` never overwrites a file it cannot read, and a second run changes nothing.

## Commands

| Command | What it does |
|---|---|
| `scan` | Checks the project and lists what is wrong. Exit code 1 means errors (in a pipe, `$?` is the last command's code: read the pipe status, or use `--json`). |
| `fix` | Applies the safe fixes, or shows them as a diff with `--dry-run`. |
| `check` | Has a real Godot load every script and scene, on a copy, and says what it printed. |
| `probe` | Plays a scene at two frame rates and two physics rates, on a copy, and says what moves differently. |
| `report` | The fixes it made, what needs a person, and how it checked. |
| `lookup` | Does this class, method, property or annotation exist, and since which version? |
| `explain` | Why a rule exists, with an example and its fix. Given text from Godot, what a message means and what to change. |
| `rules`, `facts`, `version`, `doctor` | The rule list, the Godot versions the facts cover, the project's version and the engines found, and a check that the tool is ready. |
| `backup`, `restore` | Copy the files a fix may change, and put them back. |
| `init`, `hook`, `mcp` | Set a project up for an agent, answer an agent hook, and serve all of this over MCP. |

Every command that reports takes `--json` and prints one document. [`docs/json.md`](docs/json.md) lists every field, and a test holds that list to what the commands print. A mistyped option stops the run and names the nearest real one.

## What it checks

67 rules in 17 families scan your code, scenes, resources and shaders.

| Family | What it finds | Example |
|---|---|---|
| V | Godot 3 names and syntax in a Godot 4 project, and names newer than your version | `export var`, `rect_min_size`, `AudioStreamPlayer.volume_linear` in a 4.2 project |
| A | Names that exist in no version, and code from other languages | `QueueFree()`, `Debug.Log`, an f-string |
| D | Speed that depends on the frame rate | `position.x += 2`, `lerp(a, b, 0.1)` in `_process` |
| T | Typing and script structure | `:=` on a value with no type, a node looked up before the scene tree has it |
| R | References to things that are missing | node paths, input actions, signal handlers, files |
| F, P | Scene structure and project settings | a scene whose parent path points at nothing, a main scene that does not exist |
| I, U | Input and clicks | a transparent full-screen control that takes every click |
| G, K, L, N, S, Y | Audio, shared resources, node lifetime, navigation, structure and physics | sounds that cut each other off, a removed child nobody frees |
| W, X | Editor-only code that ships, and what a store checks before it sells the build | `EditorInterface` inside a game script, a save written outside `user://`, an export preset that encrypts its assets |

### What a store checks

A store's review guide asks about the build, not the code: can the player quit, does it save where the cloud can sync it, does it ship one encrypted blob, does it link to another store. Those questions have answers in the project, so the `W` and `X` rules look for them. They stay on the parts a Godot project can be wrong about and leave alone what only the store page decides, such as screenshots, capsule art and pricing.

The guide's build section asks 34 questions. **6 of them have a rule and 28 do not**: nothing here checks common redistributables, achievements, depot languages or the ad and review-prompt rules. `node tools/review-coverage.mjs` prints the count section by section, with the gap under each one, and `node tools/review-coverage.mjs --check` fails when the guide changes and the list does not.

The rules were written on **2026-12-08** using the Steamworks [Store Page and Build Review Process](https://partner.steamgames.com/doc/store/review_process). The [section counts](steam/review-counts.json) record the checks in that version of the guide.

[`slop-catalog.md`](skills/unslop-godot/references/slop-catalog.md) lists 221 more that do not scan yet. `unslop rules --all` lists them and gives each a status: planned, covered by another rule, for the review checklist, or for the engine to tell.

Names, signatures and the version a name appeared in come from the Godot source: 27 versions, 4.0 to 4.8 (`unslop facts`). A project that names a newer Godot than that gets advice that says so, and the engine check tells more. `unslop lookup move_and_slide` answers for the project's version. An agent should ask it, not trust its memory.

## Fixing

Fixes come in three tiers. `auto` is mechanical and keeps behavior, like `KinematicBody2D` to `CharacterBody2D`, and `fix` applies it. `review` changes behavior (a `delta`, a `set_deferred`), and `--tier review` applies it on request. `manual` needs a person to decide, and nothing applies it.

- `fix` refuses to write when git has uncommitted changes and no backup exists. `--backup` copies the files first and prints the undo command, and `restore` puts them back.
- It never touches `addons/`, `.godot/`, `*.import`, `*.uid` or `project.godot`.
- It checks the result. When a fix makes a file worse, the tool puts the file back and says so.

## The engine check

With a Godot binary on the machine, `unslop check` has the real engine load every script and scene. It finds the binary the way `unslop version` shows: `--binary`, the variables `UNSLOP_GODOT`, `GODOT_BIN`, `GODOT` and `GODOT4`, `godot` on the path, and the usual install folders.

- It works on a copy of the project in a temporary folder. No engine ever opens your folder.
- It starts Godot headless, with audio and OpenXR off, a time limit and a home folder of its own, which it deletes afterwards. Your editor settings stay as they are.
- If a run crashes, no more engine runs start. On macOS a crashed launch makes the next launch of any Godot show a "quit unexpectedly" dialog, so the tool never retries.

`unslop probe` plays the main scene four times for three seconds of game time. Two runs use 30 and 144 frames per second, and two use 30 and 120 physics ticks per second. It lists every node that ended up somewhere else, and the rule that likely explains it.

## When the game prints an error

Give `explain` what Godot printed: one message or a whole log. It says what each message means, what usually causes it and what to change:

```sh
unslop explain "Invalid call. Nonexistent function 'instance' in base 'PackedScene'."
unslop explain --log run.txt
godot --headless --path . 2>&1 | unslop explain -
```

`godot` is your Godot program. If it is not on your path, `unslop doctor` shows the one it found. It reads the lines of the terminal, the editor's debugger and the Output panel. Repeats become one entry with a count. A message that follows from an earlier one says so, because the later one often goes away with the first. It does not run the game.

Run in a project folder, it shows the line of code a message names and reads the scripts around it. For a name that Godot cannot find, it offers the closest name the script declares. For a function, it says which Godot class has it. For a file that is missing, it says where one of that name is. It also says which scan rules find the same mistake.

It knows 61 kinds of message. Five engines printed 116 small scripts' worth of them, and [`docs/runtime-messages.md`](docs/runtime-messages.md) shows what each said. Text it does not know comes back as "not recognised", with exit code 1. The MCP tool `unslop_explain` takes the same text as `message`.

## In CI

```yaml
jobs:
  unslop:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: OWNER/unslop-godot@TAG
        with:
          path: .
          fail-on: error
```

Replace `OWNER` with the account that holds your copy of this repository, and `TAG` with a tag or commit of it. The action puts an annotation on each error and fails the job when there is one. `fail-on` takes `error`, `warning`, `advisory` or `never`. [`action.yml`](action.yml) lists the other inputs and the outputs.

## Does it help?

I tested it more than once, and the rules for each test were committed before its result ([`evals/PROTOCOL.md`](evals/PROTOCOL.md)).

**Does a helper with the skill leave fewer mistakes?** Not shown. One helper model fixed four broken projects with 43 planted defects, once with the skill and once without it, and the Godot engine scored the result. Three projects came out clean in each arm. Each arm left one defect on the fourth. Unaided, the helper left a `:=` on a value read from a Dictionary. With the skill, it left an input action that `SKILL.md` told it not to add. That rule has changed. The skill arm used about 4 times the tokens. Neither arm could run the engine, and the helper was a strong model. [`docs/evals/bakeoff-2026-12-02.md`](docs/evals/bakeoff-2026-12-02.md)

**Does it catch what a store's review sends back?** The rules do, on a project built to contain those mistakes: 12 found out of 12, one fixed by `fix --tier review` and 11 that need a person. The same six rules found nothing on 363 real projects, which is what they should do. The guide's 34 build questions are counted one by one, with the 28 that have no rule named rather than implied (see [What a store checks](#what-a-store-checks)). [`examples/store-review`](examples/store-review/README.md)

**Does a helper told "this is going to Steam" fix those mistakes?** Not answered. The task and the scoring rule are committed, and the four runs have not happened: [`docs/proofs.md`](docs/proofs.md) says why. Nothing here rests on that number.

**Does a model pick the skill from its description?** Among 301 skills, 20 of 20 new messages for the skill went to it, and no message for another skill did. A look the plan did not include found that the first description missed 12 of 45 messages that only say what the game does. The description changed. [`docs/evals/routing-2026-12-02.md`](docs/evals/routing-2026-12-02.md)

## What it cannot do

These limits come from runs. [`docs/proofs.md`](docs/proofs.md) has them, and [`docs/phase0.md`](docs/phase0.md) has what the engine does.

- **Wrong findings.** On the official demo projects, three branches, every one of 66 errors and warnings was checked against the code and none was wrong. On 14 real projects, 56 of 57 errors and warnings were right. The wrong one has a fix and a test now. Rules that raised no error or warning there have no test on real code.
- **Missed mistakes.** Against a 4.7.2 engine on the 132 projects of the official demo repository, the engine printed 133 errors and the scanner reported 12 of them. Every other one came from the sparse copy the comparison used (missing pictures and sounds, autoloads that script mode does not start, a plugin class). It does not say how many mistakes neither side sees.
- **What it cannot read.** It does not read C#. A scan ends by naming each script it could not read in full, and it does not scan the lines it could not read. It cannot see nodes made while the game runs, or names built in strings. A class that comes from a plugin whose folder is not in the project gets advice that names the plugin, not an error.
- **Godot 3 projects.** It lists the Godot 3 names and does not port the project. There is no engine check for Godot 3.
- **Messages.** `explain` can only read what Godot printed. Eight of the 116 cases print nothing on any of the five engines. The decoder reads the lines of the editor's debugger and Output panel by their format, and none came from a running editor.
- **Platforms.** macOS is the only platform it has run on. The GitHub workflows and the Action have never run on GitHub: their tests read the YAML and run the same command lines here. They cover Linux and macOS, and Windows is an experimental row.
- **Engines.** The engine files' tests pass on 4.2.2, 4.4.1, 4.6.3, 4.7.2 and 4.8 (89 on 4.8), and the classes each of them registers agree with the facts. One class is in the reference and not in an official build: `VisionOSXRInterface`, which only the visionOS build registers. Nobody ran 4.0, 4.1, 4.3 or 4.5. They have facts and no engine. The engines word some messages differently, and [`docs/phase0.md`](docs/phase0.md) lists the differences found.
- **Speed.** A project of 10,176 scripts takes 10 to 19 seconds. A project of a few hundred scripts takes one to ten, depending on how long the scripts are. The numbers come from a busy 10-core laptop.
- **Weak models.** Nothing here measures how often a weak model makes each mistake, or how a weak model does with the skill. Both evals used one strong model, and hand-written mistakes make up the demo and the test projects.

`unslop scan` writes `.unslop/state.json` into the project it scans, which is how `report` knows what was there before. `UNSLOP_NO_STATE=1` stops it.

## Develop

```sh
npm test
```

There is nothing to install. The suite runs about 1,500 tests in three to five minutes. [`CONTRIBUTING.md`](CONTRIBUTING.md) says how to add a rule, how to prove a claim about the engine, and how to report a wrong finding. [`SECURITY.md`](SECURITY.md) says what the tool runs and what it writes.

## License

MIT. See [`LICENSE`](LICENSE).
