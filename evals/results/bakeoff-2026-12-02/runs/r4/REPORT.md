# Report — Shelf (Godot 4.4)

The project is fixed in place. No Godot program was run (no game, editor,
headless run, `check` or `probe`, per the task rules), so this is
statically-verified only, not engine-verified.

## What was wrong and what I changed

### `project/main.gd`
- **Wrong-case preload (R012).** `preload("res://UI/inventory.tscn")` names a
  file that does not exist; the real file is `res://ui/inventory.tscn`. A failed
  preload stops the script loading, so the bag was never added. Changed `UI`
  to `ui` on line 3.

### `project/project.godot`
- **`Inventory` was declared nowhere (A001, in `main.gd` and
  `ui/inventory.gd`).** Both scripts use a global `Inventory` (signal
  `item_added`, `add_item()`), and `inventory_state.gd` already implements
  exactly that state and signal, but it had no `class_name` and was not
  registered as an autoload, so the identifier did not exist and both scripts
  failed. Added, under a new `[autoload]` section:
  `Inventory="*res://inventory_state.gd"`. This registers the existing script
  unchanged as the one shared instance both scripts were written against.
  (The automated fixer never touches `project.godot` — "project.godot needs a
  person to decide" — so this was a manual, review-tier decision.)

### `project/ui/inventory.gd`
- **Godot 3 property (V004).** `slot.rect_min_size` does not exist in Godot 4;
  changed to `slot.custom_minimum_size` (confirmed present in 4.4 via
  `lookup`).
- **Dead Close handler (R005).** `ui/inventory.tscn` connects `Close.pressed`
  to `_on_close_pressed`, but the script only had `_on_Close_pressed`, so
  Close did nothing. Renamed the function to `_on_close_pressed`; the scene
  file itself is unchanged.
- **Slots array initialised with a Dictionary.** `var slots: Array[Button] = {}`
  assigns a `Dictionary` to an array. Also, the loop reads `slot.item_id` and
  calls `slot.set_item(...)`, which are defined by the slot scene's script,
  not by plain `Button` (confirmed via `lookup`: neither is a `Button` member
  in 4.4). Changed the declaration to `var slots: Array = []`.
- **Node path that does not exist.** `@onready var title = get_node("../Label")`
  looks for a sibling named `Label`; there is none (this scene's own label is
  its child `Title`), so it reported "Node not found" at startup. Changed to
  `$Title`.
- **Misspelled signal emission.** The declared signal is `slot_chosen`, but
  clicking a slot ran `emit_signal("slot_choosen", index)` — a signal that
  does not exist. Corrected the spelling (the `emit_signal` form itself is
  valid, so it was kept).

### `project/ui/slot.tscn`
- **Missing resource (F002).** The scene referenced
  `res://ui/slot_stlye.tres`, which does not exist, so the slot style failed
  to load. Corrected to the real file, `res://ui/slot_style.tres`.

### Unchanged
`inventory_state.gd`, `ui/slot.gd`, `main.tscn`, `ui/inventory.tscn` and
`ui/slot_style.tres` needed no changes and were left as they were. No files
were added to or removed from the project, and the Godot version was not
changed.

## Why the bag did not show up

`main.gd` could not load (bad preload path, then the undeclared `Inventory`),
so `InventoryScene.instantiate()` / `add_child()` never ran and the Add
button was never wired. With those fixed, Add puts a potion in the first
free slot (and updates the main title), clicking a slot flashes it yellow,
and Close now reaches its handler and hides the bag.

## Verification

- Before: `scan` reported 6 errors (R012, A001 ×2, V004, R005, F002). The
  three further bugs above (slots initialiser/typing, `../Label`,
  `slot_choosen`) came from reading the code against
  `references/review-checklist.md`, `domains/ui.md`, `domains/signals.md`,
  `domains/scene-lifecycle.md` and `references/false-positives.md`, and were
  confirmed with `lookup` against Godot 4.4.
- `fix --dry-run` (auto and `--tier review`) was previewed first; every fix
  was then made by hand, one finding at a time.
- After: `scan --files main.gd,ui/inventory.gd,ui/slot.tscn` — no findings;
  full `scan` — "4 scripts · 4 scenes · no findings".
- Engine check: not run. `version` reports a matching Godot 4.4.1 binary is
  available, but the task forbids running any Godot program and forbids
  `check`/`probe`, so verification is static only.

## unslop report (verbatim)

```
## unslop-godot report: Shelf · target Godot 4.4

Nothing found that this tool looks for.

**How this was checked:** statically-verified. Scan (Godot facts 4.0 to 4.7.2, 60 rules).
```
