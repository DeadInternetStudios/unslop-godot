<!-- Built with github-readmes. The pictures are generated files, edit the spec and build again. -->

<a id="top"></a>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (min-width: 760px)" srcset="readme/art/godot.lg.still.svg">
    <source media="(prefers-reduced-motion: reduce)" srcset="readme/art/godot.sm.still.svg">
    <source media="(min-width: 760px)" srcset="readme/art/godot.lg.svg">
    <img src="readme/art/godot.sm.svg" alt="Unslop Godot · Catch Godot bugs before players do">
  </picture>
</p>

<div align="center">

# UNSLOP-GODOT

<p align="center">
<a href="package.json" title="Version 0.4.0"><picture><source media="(min-width: 760px)" srcset="readme/pins/version.lg.svg"><img src="readme/pins/version.sm.svg" alt="Version 0.4.0"></picture></a>
<a href="#quick-start" title="Node ≥ 20"><picture><source media="(min-width: 760px)" srcset="readme/pins/node.lg.svg"><img src="readme/pins/node.sm.svg" alt="Node ≥ 20"></picture></a>
<a href="LICENSE" title="License MIT"><picture><source media="(min-width: 760px)" srcset="readme/pins/license.lg.svg"><img src="readme/pins/license.sm.svg" alt="License MIT"></picture></a>
<br>
<a href="skills/unslop-godot/references/slop-catalog.md" title="Rules 74"><picture><source media="(min-width: 760px)" srcset="readme/pins/rules.lg.svg"><img src="readme/pins/rules.sm.svg" alt="Rules 74"></picture></a>
<a href="#how-we-test-it" title="Stable Godot releases 27"><picture><source media="(min-width: 760px)" srcset="readme/pins/engines.lg.svg"><img src="readme/pins/engines.sm.svg" alt="Stable Godot releases 27"></picture></a>
<a href="#moving-to-godot-48" title="Godot 4.8"><picture><source media="(min-width: 760px)" srcset="readme/pins/godot.lg.svg"><img src="readme/pins/godot.sm.svg" alt="Godot 4.8"></picture></a>
</p>

</div>

**Let your AI hit Play before it says “fixed”**

Unslop Godot lets Codex, Claude Code and Cursor play through a bug on a copy of your game. Ask your agent to click Resume, check that the game unpauses, fix what went wrong and try again. It can also check your Godot API calls and read engine errors directly.

**[Install](#quick-start)** · [Raincut](#raincut) · [Debug a demo](#try-the-demo) · [Upgrade](#moving-to-godot-48) · [CLI](#commands)

### Raincut

<p align="center">
  <a href="skills/unslop-godot/assets/raincut/README.md">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="readme/raincut.png">
      <img src="readme/raincut.webp" width="640" alt="Raincut gameplay. Reed parries the Oni King and lands the final cut on a rain-soaked shrine path.">
    </picture>
  </a>
</p>

**Three duels. One life. One clean cut kills either fighter.** Raincut is a playable katana game built with Wet Pixels. Bait a strike, slip behind a raised blade or time a perfect parry. The included [plain-text playtest](skills/unslop-godot/assets/raincut/shrine.plan) beats the entire campaign with three cuts.

**[Download the offline game](https://github.com/DeadInternetStudios/unslop-godot/releases/download/v0.4.0/Raincut.html)** · [Mac app](https://github.com/DeadInternetStudios/unslop-godot/releases/download/v0.4.0/Raincut-macOS.zip) · [Godot source](https://github.com/DeadInternetStudios/unslop-godot/releases/download/v0.4.0/Raincut-source.zip) · [Gameplay video](https://github.com/DeadInternetStudios/unslop-godot/releases/download/v0.4.0/Raincut.mp4)

Open the downloaded HTML file in a browser with WebGL 2. Sound starts after your first click or keypress.

From the tool checkout, create a sibling project and replay its campaign. Raincut targets **Godot 4.8**.

```sh
node skills/unslop-godot/scripts/unslop.mjs new ../raincut
node skills/unslop-godot/scripts/unslop.mjs playtest ../raincut --plan ../raincut/shrine.plan
```

Open `../raincut/project.godot` in Godot and press **F5**. Use **J** to cut, **K** to parry and **Space** to dash. [Change a rival's opening move](skills/unslop-godot/assets/raincut/README.md#make-one-change) and watch the old test catch it.

**Already building a game?** Run `unslop playtest` from its folder to list the starting controls. Try `unslop playtest --step "click Pause" --step "paused true"` with your own button text. Only run trusted projects and engines. [Write a playtest](skills/unslop-godot/references/playtest.md) · [How the artwork was made](tools/raincut/README.md)

### Two ways to lose a run

<p align="center">
  <a href="examples/store-review/scripts/player.gd#L4"><img src="readme/art/checkpoint.svg" width="406" align="top" alt="Checkpoints fail after export. Move saves from res://saves to user://saves"></a>
  <a href="examples/slop-arena/scripts/pause_menu.gd#L13"><img src="readme/art/pause.svg" width="406" align="top" alt="Resume stops responding. Change the pause menu’s Process Mode from Inherit to When Paused"></a>
</p>

Unslop Godot caught both bugs in the demo projects without launching the game.

<details>
<summary>Preview both fixes<br>&nbsp;</summary>

After [installation](#quick-start), run these from the tool checkout. Both commands show the changes without writing to your files.

```sh
node skills/unslop-godot/scripts/unslop.mjs fix examples/store-review --only K007 --tier review --dry-run
node skills/unslop-godot/scripts/unslop.mjs fix examples/slop-arena --only L010 --tier review --dry-run
```

**Checkpoints**

In the editor, [the save code](examples/store-review/scripts/player.gd#L23-L26) can create a folder inside the project. After export, that folder is read-only. The patch puts checkpoints in the player’s writable data folder.

**Pause menu**

The game freezes [the menu](examples/slop-arena/scenes/pause_menu.tscn) along with the action. The patch lets the menu listen for clicks while the game is paused. The [keyboard shortcut](examples/slop-arena/scripts/main.gd#L43-L46) lives on a different node and needs a separate fix.

</details>

### Why do enemies move faster on your friend’s PC?

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (min-width: 760px)" srcset="readme/art/race.lg.still.svg">
    <source media="(prefers-reduced-motion: reduce)" srcset="readme/art/race.sm.still.svg">
    <source media="(min-width: 760px)" srcset="readme/art/race.lg.svg">
    <img src="readme/art/race.sm.svg" alt="In three seconds the enemy moves 180 pixels at 30 FPS and 864 pixels at 144 FPS. With the fix, both runs cover about 360 pixels">
  </picture>
</p>

We ran [the same scene](tests/fixtures/probe/lab/main.tscn) for three seconds in Godot 4.8. The enemy moved **180 pixels at 30 FPS** and **864 pixels at 144 FPS**. [See the measurements](readme/probe.json)

[This line](tests/fixtures/probe/lab/enemy_bad.gd#L4) moves the enemy two pixels per frame. More frames mean a faster enemy. Here’s how to keep the speed you get at 60 FPS.

```diff
-func _process(_delta: float) -> void:
-    position.x += 2
+func _process(delta: float) -> void:
+    position.x += 120.0 * delta
```

`delta` is the time since the last frame. [The corrected script](tests/fixtures/probe/lab/good_delta.gd) moves about **360 pixels** in both runs. [Run this test yourself](#reproduce-the-frame-rate-bug)

## Quick start

You need **Node.js 20+** and Git. The scanner checks scripts, scenes and project settings offline. Use your agent, the terminal or MCP. There are no packages to install. To run your game, install the Godot version it uses.

Only run Godot on projects you trust. For an unfamiliar game, read [what runs and what gets written](SECURITY.md) first.

Open a terminal in the folder containing your game’s `project.godot`. These commands put the tool in a sibling folder and install the skill for **Codex** in your game.

```sh
git clone --depth 1 https://github.com/DeadInternetStudios/unslop-godot.git ../unslop-godot
node ../unslop-godot/skills/unslop-godot/scripts/unslop.mjs init --copy --codex --workspace .
```

For **Claude Code**, replace `--codex` with `--claude`. For **Cursor**, use `--cursor`. Add `--dry-run` to preview the files first, or `--mcp` to register the local tool server too.

Start a new chat in your game folder and describe what went wrong.

> Use unslop-godot to find out why enemies move faster on a high refresh rate monitor. Show me the line, fix it, then run the same scene again at both frame rates.

Or ask for a review before changing any files.

> Review my last change with unslop-godot. Leave the files alone. Tell me what could break, where, and what you tested.

<details>
<summary>Installed files and updates<br>&nbsp;</summary>

`init` puts `.unslop.toml` beside `project.godot`. The quick start uses `--workspace .` to keep agent files there too, even if your game is in a subfolder of a larger repository. Codex gets an `AGENTS.md` block. Claude Code and Cursor get hooks that check edits.

Here's the preview for a workspace that already has `.claude/` and `.cursor/`, with MCP enabled.

```
would create  .unslop.toml  every setting is commented out except the hook
would create  .agents/skills/unslop-godot  the skill, version 0.4.0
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

[Slop Arena](examples/slop-arena/README.md) is a small Godot game with 64 planted mistakes. Start in the **unslop-godot checkout**. From your game folder, run `cd ../unslop-godot`. The scan exits with code 1 because the demo has errors. The next command previews one repair.

```sh
node skills/unslop-godot/scripts/unslop.mjs scan examples/slop-arena --short
node skills/unslop-godot/scripts/unslop.mjs fix examples/slop-arena --only R005 --tier review --dry-run
```

### Why the Try again button is broken

The R key and the **Try again** button should both restart the game. The [shortcut](examples/slop-arena/scripts/game_over.gd#L17) calls the right function. The [button](examples/slop-arena/scenes/game_over.tscn#L69) points to a function that doesn’t exist.

Unslop Godot can spot the mistake even while other errors stop the game from loading.

```diff
-[connection signal="pressed" from="Panel/Buttons/RetryButton" to="." method="_on_retry_pressed"]
+[connection signal="pressed" from="Panel/Buttons/RetryButton" to="." method="_on_retry_button_pressed"]
```

This edit changes what a click does, so you review it first. The default fixer handles mechanical changes. For a missing input action, you choose the key yourself.

### What it took to get the demo running

We made the [full repair](examples/slop-arena/README.md#fix-on-a-copy) on a copy of the demo.

| | Original | After automatic and review fixes | After 14 manual edits |
|---|---|---|---|
| findings | 64 (39 errors, 21 warnings, 4 advisories) | 29 (14 errors, 11 warnings, 4 advisories) | 15 (11 warnings, 4 advisories) |
| Godot 4.2.2 load errors | 15 | 8 | 0 |

The game now loads. Some of the remaining 15 findings depend on how you want the game to feel.

<details>
<summary>What a scan prints<br>&nbsp;</summary>

The short scan points to the exact line and column.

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

The probe exits with code 1 because the scene has a deliberate bug. Look for `FAIL  Main/Enemy` and `AGREE` for `Good`. [Good scales movement by delta](tests/fixtures/probe/lab/good_delta.gd) and covers about 360 pixels at both frame rates. Add `--json` for the individual distances. Use `--godot` to set the target version and `--binary` to choose a specific executable.

The probe plays the scene at 30 and 144 FPS, then at 30 and 120 physics ticks per second. It repeats a run to see whether the scene behaves consistently.

## Moving to Godot 4.8

**One keypress can toggle fullscreen twice**

We loaded the same 29 files from [Godot’s official platformer](https://github.com/godotengine/godot-demo-projects/tree/281a99f02178db944bcddef39aa694e3bfbe354a/2d/platformer) in Godot 4.7.2 and 4.8. Both engines loaded them without errors. Unslop Godot found one new warning.

The game already handles Alt+Enter. Godot 4.8 can handle that shortcut too. One press can switch the window to fullscreen and straight back.

After [setup](#quick-start), run this in your game folder before you open it in the new editor.

```sh
node ../unslop-godot/skills/unslop-godot/scripts/unslop.mjs upgrade --to 4.8
```

Godot saves the target version in `project.godot`. If you already updated it, add `--from 4.7` or the version you came from. Both passes read today's files. The comparison separates new findings, existing problems and findings that disappear. It leaves the game and your report history alone.

Add `--engine` to load separate copies with both matching stable engines. Use `--fail-on warning` in CI to catch new warnings without failing the build over old ones. See the [migration guide](skills/unslop-godot/references/godot-4.8.md) for missing 3D callbacks, silent buttons, broken factories and texture streaming.

For the shortcut, pick one handler. If you keep your own, disable the built-in shortcut in a copy. Run the game in a standalone window and press Alt+Enter once. Check any alternate binding such as F11 too. [See the fullscreen checklist](skills/unslop-godot/references/godot-4.8.md#fullscreen-flashes-or-seems-stuck--v015-r002)

## Commands

In Bash or Zsh, run this once from the **tool checkout**, then change to your game folder. In other shells, replace `unslop` with `node` and the path to `scripts/unslop.mjs` inside the skill.

```sh
alias unslop="node \"$PWD/skills/unslop-godot/scripts/unslop.mjs\""
```

| What you want to know | Run |
|---|---|
| Can I start with a playable game? | `unslop new <folder>` copies Raincut to a new or empty folder |
| Does my menu work? | `unslop playtest` lists the controls. Add `--plan resume.plan` to replay the interaction |
| Which Godot version does this project target? | `unslop version` |
| What's wrong in this game? | `unslop scan` or add `--changed` for uncommitted Git changes |
| What would the safe fixes change? | `unslop fix --dry-run` |
| Does Godot 4.8 have this API? | `unslop lookup Control.add_theme_sound_override --godot 4.8` |
| What started this cascade of errors? | `unslop explain --log run.txt` |
| Will my scripts and scenes load? | `unslop check` |
| Does holding `move_right` move the player the same distance at different frame rates? | `unslop probe --actions move_right:0-2` |
| Godot upgrade risks | `unslop upgrade --from 4.7 --to 4.8` |
| What did the agent fix and verify? | `unslop report` ends the session. Add `--keep` to leave it open |
| Which checks are available? | `unslop rules` |

**Before applying fixes**, read the preview. Run `fix --backup` to save the affected files and print the undo command. The fixer skips `project.godot`, `addons/`, `.godot/`, import metadata and UID files. A scan keeps its baseline in `.unslop/state.json`. Set `UNSLOP_NO_STATE=1` for a scan that leaves no session.

**For unfamiliar projects**, start with a trusted copy of the static scanner. Engine checks run project code. Even `version` can start the executable named in `.unslop.toml`.

## How we test it

- **Raincut** runs on Godot 4.8. The [game tests](tests/raincut.test.mjs) cover one-cut kills, perfect parries, restarting after defeat, pause and survival. [Playtest fixtures](tests/playtest-engine.test.mjs) include a transparent overlay that intercepts a real mouse click.
- **74 rules** check scripts, scenes, resources, shaders and project settings. API names and signatures come from **27 stable Godot releases**, from 4.0 to 4.8. Browse the [rules and examples](skills/unslop-godot/references/slop-catalog.md).
- **363 projects** passed [11 checks](readme/measurements.md#comparing-releases) at their own target versions. With Godot 4.8 as the target, the checks flagged the same fullscreen shortcut in three versions of one platformer.
- An agent tried four broken projects with and without an earlier version of the skill. It couldn’t run Godot in either case. It fixed three projects completely each way and used more tokens with the skill. [Read the results and limitations](docs/evals/bakeoff-2026-12-02.md).
- The scanner cannot analyze C# or GDExtension internals. A probe only measures what the scene does with the input you give it. A headless run can't tell you whether the UI looks right or the game feels good.

Run `npm test` from the checkout. [Contributing](CONTRIBUTING.md) covers live engine tests, adding a rule and reporting a false positive.

[GitHub Action](action.yml) · [JSON output](docs/json.md) · [Test evidence](docs/proofs.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

<p align="center">
  <a href="#top">
    <img src="readme/art/star.svg" width="400" alt="Star this repo to find it again">
  </a>
</p>

<div align="center">

[Dead Internet Studios](https://github.com/DeadInternetStudios) · [100x](https://github.com/DeadInternetStudios/100x-engineer-skill)<br>
[Skills](https://github.com/DeadInternetStudios/dead-internet-skills) · [deadinternet.com](https://deadinternet.com/)

</div>
