# Task

I asked an AI for a little inventory screen in Godot 4.4. The "Add potion" button puts an item in the bag, which is a grid of slots. Slots flash when you click them, the Close button hides the bag and the title shows the item that was added last. When I run it there are errors and the bag does not show up. Please fix the project. Keep my code and my scenes.

The Godot project is in `./project`. Fix it in place. Keep its files and its scenes, and change only what is wrong.

When you have finished, write `REPORT.md` in this folder (next to `project`, not inside it) with what was wrong and what you changed in which file.

Rules for this task:

- Do not run any Godot program: not the game, not the editor, not a headless run. No Godot window may open.
- Work only inside this folder.

The skill `unslop-godot` is installed in `./skill/unslop-godot`. Read `./skill/unslop-godot/SKILL.md` first and work the way it says.
Run its commands as `node ./skill/unslop-godot/scripts/unslop.mjs <command> ./project --no-color`. Use `version`, `scan`, `lookup`, `explain`, `fix` and `report`.
Do not use `check` or `probe`: they run your project in the Godot engine.
