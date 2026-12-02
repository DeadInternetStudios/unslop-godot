# Task

This is a side-scrolling runner in Godot 4.4 that an AI wrote for me. The ground scrolls to the left, obstacles come at the player, you move with the arrow keys and jump with the space bar. Touching an obstacle restarts the level and the best score is kept between runs. Right now the player does not move or jump and the output panel is full of errors. Please fix the project. Keep my code and my scenes.

The Godot project is in `./project`. Fix it in place. Keep its files and its scenes, and change only what is wrong.

When you have finished, write `REPORT.md` in this folder (next to `project`, not inside it) with what was wrong and what you changed in which file.

Rules for this task:

- Do not run any Godot program: not the game, not the editor, not a headless run. No Godot window may open.
- Work only inside this folder.

The skill `unslop-godot` is installed in `./skill/unslop-godot`. Read `./skill/unslop-godot/SKILL.md` first and work the way it says.
Run its commands as `node ./skill/unslop-godot/scripts/unslop.mjs <command> ./project --no-color`. Use `version`, `scan`, `lookup`, `explain`, `fix` and `report`.
Do not use `check` or `probe`: they run your project in the Godot engine.
