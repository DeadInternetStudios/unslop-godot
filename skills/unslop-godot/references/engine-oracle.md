# The engine check

What `unslop check` does, what it can tell you and what it cannot. Read this before you trust a clean result.

## What it runs

`unslop version` lists the Godot binaries it found. It looks at `--binary`, the variables `UNSLOP_GODOT`, `GODOT_BIN`, `GODOT` and `GODOT4`, `godot` on the path and the usual install folders. `check` takes the binary with the project's minor version if there is one, and otherwise the nearest newer one.

For a version comparison, `unslop upgrade --from 4.7 --to 4.8 --engine` requires both exact stable builds selected by the bundled facts. It checks each on a separate copy and stops if either load is incomplete. Use `--from 4.7.0` for the first 4.7 release. Omit `--engine` for untrusted projects. A temporary copy protects against editor writes to the original, but importing can still execute project code.

Every engine run:

- works on a copy of the project in a temporary folder. The engine writes `.godot/` and `.uid` files when it imports, so it never opens the user's folder.
- starts Godot headless with audio and OpenXR off, under a time limit, in a home folder of its own that is deleted afterwards. The user's editor settings stay as they are.
- loads every script and scene of the copy and prints what Godot said. With `--deep` it also builds each scene, which runs the `_init` of the attached scripts and never `_ready`.

The engine's exit code means nothing: Godot exits 0 on a script with parse errors. The check reads the messages instead.

If a run crashes, no later engine run starts in that process. On macOS a crashed launch makes the next launch of any Godot show a "quit unexpectedly" dialog, which is why the tool never retries.

## What the engine catches

- syntax errors, unknown identifiers and classes, a base class that does not exist
- engine callbacks with the wrong signature (`func _process():` without `delta`)
- `:=` on a value that has no type
- a `preload` of a file that is not there, a resource file that is not there
- a scene that fails to load (an `ExtResource` nobody declared)

## What it cannot see

- A member that does not exist on a typed object, like `material.flags_unshaded`. Godot loads the script and fails only when the line runs. The scan covers this from the class reference.
- Godot 3 class names in scenes. Most of them load as an alias, so a clean check does not make a scene Godot 4 clean.
- Anything that needs the game to run: delta and frame-rate bugs, physics changes inside signal callbacks, input actions and node paths that are missing, signal handlers with the wrong arguments.
- Autoloads. Script mode starts none, so a script that names one gets "Identifier not found". The check drops those messages when the name is in `[autoload]` of `project.godot`, and says how many it dropped.

## Versions

The project's version decides what exists, whatever binary runs.

- A binary newer than the project accepts names the project does not have. Judge whether a name exists with `unslop lookup`. Treat the engine's parse and type errors as real.
- A binary older than the project can refuse syntax the project is allowed to use. `Dictionary[String, int]` does not parse before 4.4. The output says when this applies.

## Reading a result

- An engine error that the scan also reported is explained by it. Fix the scan finding and run the check again.
- An engine error the scan did not explain is the check's own finding. Read the line, find the cause, and do not guess a name: use `unslop lookup`.
- A clean check is evidence about syntax and names only. The report says `engine-verified` for a complete run without errors, and still lists what the scan and the review found.

## When it says unavailable

There is no matching binary, the project is Godot 3, the engine crashed or timed out, or fewer files loaded than the project has. Write "engine check: unavailable" in the report with the reason. Do not start Godot or its editor yourself, and do not run `--import` or the Godot 3 converter on the user's folder.
