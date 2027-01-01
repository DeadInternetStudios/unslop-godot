---
description: Inspect a running Godot scene and check a short sequence of actions and outcomes
argument-hint: "[project folder] [--scene res://menu.tscn] [--step 'click Play']"
---

Use the unslop-godot skill on an existing project. Run only when you trust the game code and the selected Godot executable. The playtest runs on a temporary copy. Change nothing in the project.

Read $ARGUMENTS as a project path, scene or ordered gameplay steps. Call `unslop_playtest` with a `steps` array when using MCP. On the CLI, send one argument per step as in `playtest --step='click Play' --step='see New Game'`. With no steps, inspect the current scene, visible text and buttons.

`click` and `see` use exact visible text or an absolute `/root/...` Control path. A click checks that the button emits `pressed`. Check the outcome with a later assertion such as `see New Game`, `scene res://level.tscn` or `paused true`. Use `press ui_accept` for an InputMap action or `wait 30` to advance 30 frames at 60 FPS.

Report the observations or the first failed step. Exit 1 means a failed step or game error. Exit 2 means the run could not complete.
