# unslop-godot

**Give your coding agent a way to test the Godot code it writes.**

An enemy moves **180 pixels at 30 FPS** and **864 pixels at 144 FPS**. Same scene. Same three seconds. Perfectly valid GDScript.

```gdscript
func _process(_delta: float) -> void:
    position.x += 2
```

That's two pixels *per frame*. We ran [this scene](tests/fixtures/probe/lab/main.tscn) in Godot 4.8. unslop-godot measured the difference and traced it to [line 4](tests/fixtures/probe/lab/enemy_bad.gd#L4). If it felt right at 60 FPS, the fix is `position.x += 120.0 * delta`, with the parameter renamed to `delta`.

<!-- Visual note: Two copies of the same Godot sprite start on one vertical line. Run the same three-second clock above lanes labeled 30 FPS and 144 FPS. Stop at 180 px and 864 px. On replay, switch to speed * delta and let the sprites finish together. Keep the labels visible in a static frame. -->

**unslop-godot** is an open-source skill for Codex, Claude Code, Cursor and other agents that read `SKILL.md`. It checks GDScript against your version of Godot, follows connections between scripts and scenes, and can run a copy of your game to test a fix. You can also use it from the terminal or over MCP.

[Quick start](#quick-start) · [Try the demo](#try-the-demo) · [Godot 4.8](#moving-to-godot-48) · [Commands](#commands) · [Evidence](#how-we-test-it)

## Quick start

You'll need **Node.js 20+** and Git. The scanner works offline with no packages to install. For engine checks, install the Godot version your game uses.

Open a terminal in the folder containing your game's `project.godot`. These commands put the tool in a sibling folder and install the skill in your game for **Codex**.

```sh
git clone --depth 1 https://github.com/DeadInternetStudios/unslop-godot.git ../unslop-godot
node ../unslop-godot/skills/unslop-godot/scripts/unslop.mjs init --copy --codex --workspace .
```

For **Claude Code**, replace `--codex` with `--claude`. For **Cursor**, use `--cursor`. Add `--dry-run` to preview the files first, or `--mcp` to register the local tool server too.

Start a new agent session in your game and give it a symptom.

> Use unslop-godot. My player moves slower when I raise the physics tick rate. Reproduce it, show me the line, and check the same input again after the fix.

For a review, try this instead.

> Review the last change with unslop-godot. Leave the files alone. Tell me what could break, where, and what you actually tested.

<details>
<summary>What gets installed, how to update, and other agents</summary>

`init` puts `.unslop.toml` beside `project.godot`. The quick start uses `--workspace .` to keep agent files there too, even if your game is in a subfolder of a larger repository. Codex gets an `AGENTS.md` block. Claude Code and Cursor get hooks that check edits.

Here's the preview for a workspace that already has `.claude/` and `.cursor/`, with MCP enabled.

```
would create  .unslop.toml  every setting is commented out except the hook
would create  .agents/skills/unslop-godot  the skill, version 0.3.0
would create  .claude/skills/unslop-godot  a link to .agents/skills/unslop-godot
would create  .claude/settings.json  SessionStart and PostToolUse hooks
would create  .cursor/hooks.json  sessionStart and postToolUse hooks
would create  .cursor/rules/unslop-godot.mdc  a rule for Cursor, read when a Godot file is in play
would create  .mcp.json  the server that starts with "mcp"
would create  .cursor/mcp.json  the server that starts with "mcp"
```

To update, pull the latest changes in the tool checkout and rerun your install command with `--update`. This replaces the installed skill folder when the versions differ. Save any local edits to that folder first.

Other agents can load [the skill folder](skills/unslop-godot/) directly. To build an uploadable archive, run `npm run build:skill` in the tool checkout. The result is `dist/unslop-godot.skill`. The full repository also includes [plugin commands](commands/) and a [reviewer agent](agents/godot-slop-reviewer.md).

</details>

## Try the demo

[Slop Arena](examples/slop-arena/README.md) is a small Godot game with 64 planted mistakes. Start in the **unslop-godot checkout**. The first command exits with code 1 because the project has errors. The second previews one repair.

```sh
node skills/unslop-godot/scripts/unslop.mjs scan examples/slop-arena --short
node skills/unslop-godot/scripts/unslop.mjs fix examples/slop-arena --only R005 --tier review --dry-run
```

The **Try again** button is wired to a function that doesn't exist. The keyboard shortcut calls the right one. The agent can follow the button's signal from [the scene](examples/slop-arena/scenes/game_over.tscn#L69) to [the function](examples/slop-arena/scripts/game_over.gd#L17) and show you this diff.

```diff
-[connection signal="pressed" from="Panel/Buttons/RetryButton" to="." method="_on_retry_pressed"]
+[connection signal="pressed" from="Panel/Buttons/RetryButton" to="." method="_on_retry_button_pressed"]
```

That edit changes what happens when you click, so it waits for review. The default fixer handles mechanical changes. A missing input action needs a decision about which key the player should press.

<!-- Visual note: Trace a signal wire from Try again to the missing handler. Use the one-line diff above as the transition, then reconnect the wire to the existing function. -->

Here's how the [full repair](examples/slop-arena/README.md#fix-on-a-copy) went on a copy of the demo.

| | As shipped in the demo | After automatic and review fixes | After 14 manual edits |
|---|---|---|---|
| findings | 64 (39 errors, 21 warnings, 4 advisories) | 29 (14 errors, 11 warnings, 4 advisories) | 15 (11 warnings, 4 advisories) |
| Godot 4.2.2 load errors | 15 | 8 | 0 |

The game loads. There are still 15 things to look at, including how it feels to play.

<details>
<summary>What a scan prints</summary>

One line from the short scan above.

```
scripts/spider.gd:1:9: error V001 `KinematicBody2D` is the Godot 3 name; Godot 4 calls it `CharacterBody2D` (extends).
```

Leave off `--short` to get the repair options and an explanation for each finding.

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

</details>

### Reproduce the frame-rate bug

With Godot 4.8 installed, run this from the tool checkout.

```sh
node skills/unslop-godot/scripts/unslop.mjs probe tests/fixtures/probe/lab --godot 4.8
```

Exit code 1 is expected for this deliberately broken scene. Look for `FAIL  Main/Enemy` and `AGREE` for `Good`. [Good scales movement by delta](tests/fixtures/probe/lab/good_delta.gd) and covers about 360 pixels at both frame rates. Add `--json` for the individual distances.

The probe plays the scene at 30 and 144 FPS, then at 30 and 120 physics ticks per second. It repeats a run to see whether the scene behaves consistently.

## Moving to Godot 4.8

Godot 4.7.2 and 4.8 both loaded all 29 scripts and scenes in the [official 2D platformer](https://github.com/godotengine/godot-demo-projects/tree/281a99f02178db944bcddef39aa694e3bfbe354a/2d/platformer) without errors. The comparison still flagged one new warning.

**Alt+Enter can toggle fullscreen twice.** The game binds it to a custom action in [project.godot](https://github.com/godotengine/godot-demo-projects/blob/281a99f02178db944bcddef39aa694e3bfbe354a/2d/platformer/project.godot#L102-L106). [The script](https://github.com/godotengine/godot-demo-projects/blob/281a99f02178db944bcddef39aa694e3bfbe354a/2d/platformer/game.gd#L8-L16) switches window mode. [Godot 4.8 handles that shortcut too](https://docs.godotengine.org/en/4.8/tutorials/migrating/upgrading_to_godot_4.8.html#input).

Disabling the built-in shortcut on a copy cleared the new warning and kept the game's F11 binding. The last check needs a standalone window. Press each key once and watch for one transition.

<!-- Visual note: One Alt+Enter keystroke. Two handlers light up in sequence and the window returns to its starting size. Repeat with one handler disabled. Label this as a diagram, not a recording. -->

Before opening your own game in the new editor, run this from the game folder after the quick start.

```sh
node ../unslop-godot/skills/unslop-godot/scripts/unslop.mjs upgrade --to 4.8
```

Already changed the project's version? Add `--from 4.7` or the version you came from. Both passes read today's files. The comparison separates new findings, existing problems and findings that disappear. It leaves the game and your report history alone.

Add `--engine` to load separate copies with both matching stable engines. Use `--fail-on warning` in CI to catch new warnings without failing the build over old ones. See the [4.8 guide](skills/unslop-godot/references/godot-4.8.md) for missing 3D callbacks, silent buttons, broken factories, texture streaming and more.

## Commands

In Bash or Zsh, run this once from the **tool checkout**, then change to your game folder. In other shells, replace `unslop` with `node` and the path to `scripts/unslop.mjs` inside the skill.

```sh
alias unslop="node \"$PWD/skills/unslop-godot/scripts/unslop.mjs\""
```

| What you want to know | Run |
|---|---|
| Which Godot version does this project target? | `unslop version` |
| What's wrong in this game? | `unslop scan` or add `--changed` for uncommitted Git changes |
| What would the safe fixes change? | `unslop fix --dry-run` |
| Does Godot 4.8 have this API? | `unslop lookup Control.add_theme_sound_override --godot 4.8` |
| What started this cascade of errors? | `unslop explain --log run.txt` |
| Will my scripts and scenes load? | `unslop check` |
| Does holding Right move the player the same distance at different frame rates? | `unslop probe --actions move_right:0-2` |
| What changes between releases? | `unslop upgrade --from 4.7 --to 4.8` |
| What did the agent fix and verify? | `unslop report` |
| Which checks are available? | `unslop rules` |

**Before applying fixes**, read the preview. Run `fix --backup` to save the affected files and print the undo command. The fixer skips `project.godot`, `addons/`, `.godot/`, import metadata and UID files. A scan keeps its baseline in `.unslop/state.json`. Set `UNSLOP_NO_STATE=1` for a scan that leaves no session.

**For unfamiliar projects**, start with a trusted copy of the static scanner. Engine checks run project code. Even `version` can start the executable named in `.unslop.toml`. Read [what runs and what gets written](SECURITY.md) before enabling engine checks.

## How we test it

- **74 rules** check scripts, scenes, resources, shaders and project settings. API names and signatures come from **27 stable Godot releases**, from 4.0 through 4.8. Browse the [rules and examples](skills/unslop-godot/references/slop-catalog.md).
- **363 demo projects** went through the 11 new or extended checks. At their declared versions those checks produced no findings. Targeting 4.8 produced three warnings, all for the fullscreen shortcut in different versions of the same platformer.
- **A head-to-head test** gave an agent four broken projects, with and without an earlier version of this skill. Both runs fixed three projects completely. The skill used more tokens. [Read the results and limitations](docs/evals/bakeoff-2026-12-02.md).
- **A clean load has limits.** The scanner cannot analyze C# or GDExtension internals. A probe only measures what the scene does with the input you give it. A headless run can't tell you whether the UI looks right or the game feels good.

Run `npm test` from the checkout. [Contributing](CONTRIBUTING.md) covers live engine tests, adding a rule and reporting a false positive.

[GitHub Action](action.yml) · [JSON output](docs/json.md) · [Test evidence](docs/proofs.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

Made by [Dead Internet Studios](https://github.com/DeadInternetStudios), the team behind [100x](https://github.com/DeadInternetStudios/100x-engineer-skill).
