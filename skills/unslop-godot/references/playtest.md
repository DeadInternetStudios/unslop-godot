# Test a player interaction

Read this when a game starts but an input, menu or transition behaves differently from what the player expects. Run only a trusted project with a trusted engine. Godot executes code during import and play. The temporary copy and separate home protect ordinary project files and saves. Game code still has host and network access.

## Try it in Raincut

From a parent directory, use a new or empty destination. The first command only copies the starter. The second runs Godot 4.8 without a window.

```sh
unslop new my-game
unslop playtest my-game --plan my-game/shrine.plan
```

The plan pauses, resumes and clears three duels on one life. A single clean cut kills either fighter. The plan waits for the same prompts a player sees. Open `my-game/project.godot` in Godot and press F5 to try it yourself. Press **K** on gold, **Space** on red and **J** on blue.

In `rivals.gd`, increase the first rival's `windup` by 12 ticks. Replay the plan. Waiting for the prompt should still work. Change the Ash Guard's opening from `["slash"]` to `["sweep"]` and the old defense should now fail at step 7. Check the prompts that appeared during the wait before deciding whether to fix the game or the plan.

## Test your own game

1. From the project, run `unslop playtest` to inspect its main scene. It lists up to 24 visible buttons and labels in the main viewport. Use `--scene res://menu.tscn` to start elsewhere.
2. Pair an input with an observation. For example, save the following as `resume.plan` if these are your actual button names.

```text
click Pause
paused true
see Resume
click Resume
paused false
```

3. Run `unslop playtest --plan resume.plan` or use repeated `--step` options. With MCP send `steps` as an ordered array of strings to `unslop_playtest`. Plan file paths are relative to the shell's working directory. Plans accept up to 64 steps, 512 characters per line and 64 KiB in total. Blank lines and lines beginning with `#` are ignored.
4. If a click fails, check which control received it. Inspect the active overlay, mouse filtering and pause processing. If the click succeeds but the assertion fails, check the signal connection or transition. Replay the same steps after a change.

| Step | What it checks |
| --- | --- |
| `click Play` | Sends a mouse movement and a left click to a button's center. Requires its pressed signal. For duplicate text use an exact path such as `click /root/Menu/Play`. |
| `see Ready` | Looks for exact control text or an absolute control path visible in the tree. Occlusion, transparency, clipping and custom drawing require a visual check. |
| `press jump` | Presses and releases the named InputMap action. Raw physical key handlers may behave differently. |
| `scene res://run.tscn` | Waits for that exact current scene path. |
| `paused true` | Checks the tree's pause flag. Use `false` for resumed play. |
| `wait 30` | Advances a fixed number of process frames, from 1 to 600. Prefer waiting for an observable result. |

The runner uses 60 fixed frames per second. It waits up to 180 frames for a control or observation. The first failed step stops the plan. Exit 0 means an inspection finished or every requested step passed. Exit 1 means a failed step or a Godot error. Exit 2 means setup or execution could not finish. Use `--json` for the step evidence and final screen. `--timeout` sets the limit for each engine run in seconds.

Report what the plan actually exercised. Input-only success, an inspection and a working user flow are different levels of evidence. A playtest leaves repair history alone. Use `scan` and `check` separately to assess the code.
