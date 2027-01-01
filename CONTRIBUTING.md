# Contributing

The most useful thing you can send is a mistake an AI wrote in Godot code that this tool did not catch. Open an issue with the template "An AI wrote Godot code and it was wrong". Ten lines of script are enough.

The second most useful is a finding that was wrong. A wrong finding costs more than a missed one, because people stop reading a report that cries wolf. Use "A finding that is wrong", and say how you know the code is correct.

## Set up

You need Node 20 or newer. There is nothing to install: the skill has no dependencies, and `npm test` needs none either.

Clone this repository, or download it as a ZIP and unpack it. Then run the tests in its folder:

```sh
npm test
```

In this file, `unslop-godot` means `node skills/unslop-godot/scripts/unslop.mjs`.

The default suite skips live engine runs and checks that need the demo corpus. Run `UNSLOP_ENGINE_TESTS=/path/to/godot npm test` for the engine checks. Set `UNSLOP_CORPUS` to your local corpus folder to include the corpus checks. See `tools/fetch-corpus.mjs` for the download.

Where things are:

| Folder | What is in it |
|---|---|
| `skills/unslop-godot/` | The skill itself: `SKILL.md`, the scripts, the facts from the Godot source, the reference pages. This folder is what gets installed. |
| `tests/` | Tests, and `tests/fixtures/rules/<ID>/` for each rule. |
| `tools/` | Maintainer tools: build the facts, run a probe, scan a corpus, watch for new Godot tags, run the evals. |
| `evals/` | Four broken projects with their reference solutions, the routing messages, and `PROTOCOL.md`. |
| `examples/slop-arena/` | A small game with 64 planted mistakes, and the list of them. |
| `verify/` | Four models of what `fix` and the engine runner must never do, and `ledger.tsv`, which lists the properties they check. See [Keep the properties true](#keep-the-properties-true). |
| `docs/` | `phase0.md` (what the engine does, measured), `json.md` (the `--json` output), `proofs.md` (what was measured, and what it does not show). |

## Add a rule

Fixtures come first, and you watch them fail before you write the rule. A fixture that passes without the rule proves nothing.

### 1. Pick an ID

`unslop-godot rules --status planned` lists the mistakes we have written down and not built, each with an ID, a severity and a tier. Take one of those. A rule that the list does not name gets a new ID, and goes in `OWN` in `tests/rule-index.test.mjs` with a reason.

### 2. Write the fixtures

Put them in `tests/fixtures/rules/<ID>/`.

- `bad.gd` holds code the scanner must report. Put `#~ <ID>` at the end of each line that must raise the rule. Several rules on one line: `#~ D001, V012`.
- `good.gd` is code that must stay silent. Put the correct version of the same thing here, and the nearby patterns a rule could mistake for it. Most of the work in a rule is in this file.
- `bad.fixed.gd` is what `fix --tier auto` makes of `bad.gd`, and `bad.fixed-review.gd` is what `--tier review` makes of it. Skip them if the rule has no fix. A second run of `fix` must change nothing.
- Scenes, resources and `project.godot` use `;~`, shaders `//~`. `#! godot 4.2` on a line of its own sets the project's version, and 4.3 is the default. A folder, such as `bad-menu/`, holds a fixture that needs more than one file.

### 3. Watch them fail

```sh
node --test tests/rules.test.mjs
```

Each marker must come back as `missing <ID> at bad.gd:12`. If the test passes, the fixture does not test the rule.

### 4. Write the rule

Rules live in `skills/unslop-godot/scripts/lib/rules/`. A rule is a call to `defineRule`. It takes an ID, a family, a title, a severity, a confidence, a tier, a one-line summary, a `why` and a `check` function. The comment at the top of `registry.mjs` shows the shape, and `k-json.mjs` is a short rule to start from. Import your module from `rules/index.mjs`.

Say what is wrong, in what the engine does, and what to write instead, in the words of the project's Godot version. The reader may know no Godot. A message that names the thing and the line is better than one that explains the engine.

### 5. Check it against code written by people who know Godot

```sh
node tools/fetch-corpus.mjs
node tools/scan-corpus.mjs ~/.cache/unslop-godot/corpus --only <ID> --list
```

This fetches the official demo projects and lists every finding your rule makes in them. Each error or warning there needs a reason, because those projects are mostly correct. A wrong finding becomes a `good` fixture and a change to the rule, then you scan again.

### 6. Prove a claim about the engine

If your rule says "Godot 4.4 does X", something must have run. Write a probe in `tools/probes/`, a script that extends `SceneTree`, prints what the engine does and quits, and run it:

```sh
node tools/run-probe.mjs tools/probes/<name>.gd --godot 4.2
```

For a rule that Godot itself can confirm, `node tools/engine-agree.mjs <ID> --godot 4.2,4.7` compares the rule with what the engine refuses, line by line. Say in the comment above the rule which versions you ran and what came back. Write a claim you did not measure as unmeasured.

When an engine words a message in a way the check should read, add a case to `tests/fixtures/engine-messages.mjs` with the text and the rule. `node tools/engine-messages.mjs` prints what each engine says for every case, and `docs/phase0.md` section 3g lists the cases as a table that a test holds to the fixture.

A message the running game prints belongs in the decoder. Add a case to `tests/fixtures/runtime-messages.mjs`, an entry to `skills/unslop-godot/scripts/lib/decode/catalog.mjs`, and record what each engine said with `node tools/runtime-messages.mjs --godot 4.7 --write`, one engine at a time. `docs/runtime-messages.md` says how, and `node tools/runtime-messages.mjs --table` prints the tables a test holds that page to. Do not write a case that makes the engine crash.

### 7. Rebuild and run everything

```sh
node tools/build-catalog.mjs
npm test
```

`build-catalog` writes the catalog (`references/slop-catalog.md`) and the examples for `explain` from the rules and their fixtures. The test suite fails when they are out of date.

## What to leave alone

- **Correct code.** `move_and_collide(velocity * delta)`, `velocity += gravity * delta`, `connect("pressed", _f)` and `emit_signal` are right. A rule that changes them is the bug.
- **Dependencies.** The skill folder imports Node's built-ins and nothing else. A test fails if it does not.
- **Text from the Godot documentation.** Paraphrase it and link to the page. Credit goes in `skills/unslop-godot/facts/NOTICE`.
- **Version claims without a source.** A statement about a version needs a facts file or an engine run behind it.
- **Starting the engine.** Every engine run goes through `runGodot` in `scripts/lib/engine/oracle.mjs`. It runs headless with no sound and no XR. It gives the engine a home folder of its own and a timeout, and it never retries a crash. A crashed Godot makes macOS show a dialog at every later start. Only that module may import `child_process`, and a test fails if another file does.
- **Singletons.** Never instantiate one in a probe. `ProjectSettings.new()` crashes the engine on 4.2.2 and 4.7.2.

## Keep the properties true

`fix` rewrites other people's scripts, and the engine runner starts a program that can crash a Mac. Each has a few things that must never happen, and `verify/` holds a program for each group. A program runs the tool's own functions on a small model, and exits 1 with the steps that break a property. `npm test` runs them (`tests/verify.test.mjs`), and so does this:

```sh
node verify/plan.check.mjs      # what the planner may plan, for every set of up to 3 fixes from a menu of 51
node verify/run.check.mjs       # what a run of fix may write, and what it must put back
node verify/again.check.mjs     # a second run changes nothing, for every fixture and the demo
node verify/engine.check.mjs    # every engine run ends and leaves nothing, with stand-ins in place of an engine
```

When you change `plan.mjs`, `edits.mjs`, `apply.mjs`, `backup.mjs`, `git.mjs` or `oracle.mjs`, run them. A failure names the property and the steps. Fix the code. Change the property only when the promise changed on purpose, and say so in the pull request. `verify/ledger.tsv` has one row per property, with the level (`exhaustive`, `bounded` or `sampled`), the code it covers and a run that failed on a planted defect (`verify/red/`). The [100x skill](https://github.com/DeadInternetStudios/100x-engineer-skill) keeps the ledger: `100x verify status` says which rows are stale, and `100x verify mutate <id>` plants defects in a copy and lists the ones the check missed (`verify/mutation/` has the last reports). You do not need it to run the checks. `docs/proofs.md`, section 5, says what they show and what they do not.

A row of kind `waived` is code that no property covers. It says why, and which tests pin the code. A changed code file that no row covers needs a property or a waiver before `100x finish` passes.

On Node 26, `100x verify mutate` stops at the two links in `.agents/skills` and `.claude/skills`, which point at the skill folder. Take them away for the run and `git checkout -- .agents/skills .claude/skills` afterwards.

## Measure a change to the description or to SKILL.md

[`evals/PROTOCOL.md`](evals/PROTOCOL.md) says how the skill is measured, and [`docs/evals/`](docs/evals/) has the results.

- **Routing.** Does a model pick the skill from its description? `node tools/routing.mjs stage <dir> --set tune` writes the messages and the list of skills for a model to answer from, and `score <dir>` counts the answers. `--with <folder of skills>` puts the skill among the skills of your machine, which is the case that matters. Change the description against the tune set only. A set whose misses you have read is retired in `evals/triggers.json`, and a score of it is a tuned number. Get a new holdout from a helper that has not seen the description.
- **Bake-off.** `node tools/bakeoff.mjs baseline` measures the four broken projects as given and with their reference solutions. `stage` and `score` set up and count a helper's fixes, with the skill and without it. The protocol says what each helper may do and what the numbers cannot show.

## The facts and the watcher

`tools/` generates the facts in `skills/unslop-godot/facts/` from the Godot source, one tag at a time. `tools/data/stable-tags.json` lists the tags, and `tools/watch.mjs` does the upkeep:

```sh
node tools/watch.mjs check                    # is there a new stable tag? (exit 10 means yes)
node tools/watch.mjs update --dry-run         # rebuild in a temp folder, write nothing
node tools/watch.mjs simulate 4.5.2-stable    # rebuild as if this tag were new; the result must equal the committed files
```

The GitHub workflow `godot-watch` runs `update` every Monday and opens a pull request when it finds a new tag. It needs the repository setting "Allow GitHub Actions to create and approve pull requests". A pull request made with the default token does not start other workflows, so the watcher starts `ci` on its branch itself. The `facts` workflow runs `simulate`. It fails when a committed fact differs from what the tools make, so a hand edit to a generated file does not get through.

`manifest.json` holds a hash of `tools/build-facts.mjs` and everything in `tools/lib/`. After you change either, run `node tools/build-facts.mjs --quiet`. If you forget, `simulate` prints `DIFFERENT` next to `manifest.json`.

## Commits and pull requests

Small commits with plain messages say what changed and why. The pull request template has a short checklist, and most of it is the steps above. Say in the pull request what you ran, and what it printed.

## Raincut and playtesting

The [starter](skills/unslop-godot/assets/raincut/README.md) is a working game. Make changes on a fresh copy from `new` or test the source through `playtest` to keep generated import data out of the skill.

```sh
node skills/unslop-godot/scripts/unslop.mjs new ../raincut
node skills/unslop-godot/scripts/unslop.mjs playtest ../raincut --plan ../raincut/shrine.plan
UNSLOP_ENGINE_TESTS=/path/to/godot-4.8 node --test --test-concurrency=1 tests/playtest-engine.test.mjs tests/raincut.test.mjs
```

The interaction fixtures run across the CI engine matrix. Raincut targets Godot 4.8. Pair each input with a meaningful observation. If a sequence changes, record the old plan's failure and verify the new behavior in game before updating the plan. See [the painting and packaging guide](tools/raincut/README.md) for the stage, source archive, offline HTML and Mac app.

## Editing the README

Edit `readme.spec.json` in this repository. The README and Deepblue artwork are generated by the separate local checkout of `github-readmes-system`. Keep that checkout next to this one. There is no registry package to install.

```sh
node ../github-readmes-system/scripts/studio-build.mjs .
node ../github-readmes-system/studio/godot.mjs --check .
node --test tests/readme.test.mjs
```

The movement diagram uses a short extract of a real run in `readme/probe.json`. To reproduce the measurement, use the stable Godot 4.8 binary and run the following from the tool checkout.

```sh
node skills/unslop-godot/scripts/unslop.mjs probe tests/fixtures/probe/lab --godot 4.8 --json
```

The deliberate bug makes the command exit with code 1. Compare the frame rate distances for `Main/Enemy` and `Main/Good`. Keep machine-specific paths out of the extract. Check the numerical labels against the results whenever the fixture changes.

### Smoke test the install

Use Node.js 20+ and Git in a clean game folder. To test what someone gets from GitHub after publication, keep the tool checkout beside the game.

```sh
git clone --depth 1 https://github.com/DeadInternetStudios/unslop-godot.git ../unslop-godot
node ../unslop-godot/skills/unslop-godot/scripts/unslop.mjs init --copy --codex --workspace . --dry-run
```

For a game path containing spaces, also test the quoted alias from the tool folder.

```sh
alias unslop="node \"$PWD/skills/unslop-godot/scripts/unslop.mjs\""
```

The README test checks the actual CLI output, command flags, and file paths for a sample project. Run the engine checks separately with Godot 4.8 installed. The [4.8 guide](skills/unslop-godot/references/godot-4.8.md) covers the upgrade.

### GitHub listing

Review the description, homepage, links and topic choices in [readme/github.json](readme/github.json). The file records proposed settings. Changing it leaves the live GitHub listing alone. Generate the social preview with `node ../github-readmes-system/studio/social.mjs readme.spec.json` and compare the PNG under the system’s `out/social` with [the proposed image](.github/social-preview.png).
