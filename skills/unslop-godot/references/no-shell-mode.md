# Working without a shell

If MCP is available, use `unslop_version` and `unslop_scan`. For an upgrade, call `unslop_upgrade` with `to` set to the destination and `from` set to the original version if the project already moved. Keep `engine` off for untrusted projects. If you have only source text, use [the 4.8 guide](godot-4.8.md) to check callbacks, shortcuts and project settings by hand.

When you cannot run commands (a chat window, an agent with no terminal), you do the scanner's job by reading. It is slower and it finds less, so the report says what was not run.

If you can read files and search them but not run commands, search the reference pages with Grep instead of reading them whole.

## The order

1. **Version.** If the project is attached, read `project.godot`. `config/features=PackedStringArray("4.3", ...)` gives the version. `config_version=5` is Godot 4 and `config_version=4` is Godot 3. For pasted code, ask once: "Which Godot version is this for?" If nobody knows, use the newest version in `version-cheatsheet.md` and say so.
2. **Names.** For every call into the engine ask whether the name is Godot 4. Read `godot3-to-4.md` (it is short) and search `godot3-renames.md` for any name you doubt. A name that is in neither page and that you are not sure of is not verified: write "could not verify `Name`" instead of guessing a replacement.
3. **Versions.** Check `version-cheatsheet.md`. If the project is older than a name's version, the name is wrong for this project even though it exists.
4. **Shapes the scanner finds.** Look at the rule titles in `slop-catalog.md` and check the code against them: `:=` on a value with no type, engine callbacks with the wrong parameters, Godot 3 keywords (`export var`, `onready`, `yield`, `setget`), per-frame changes without `delta`, physics changes inside signal callbacks, input actions and node paths that nothing defines.
5. **Judgment.** Walk `review-checklist.md` over the code the AI wrote or changed, and check `false-positives.md` before you flag anything.
6. **Domain.** If the code is about physics, input, UI, saving, navigation or another area, read the matching note in `domains/`.
7. **Fix.** Change as little as you can, in the user's style. Do not use a name you have not verified.

## The report

Use the same shape as `unslop report`:

```
## unslop-godot report: <project or file> · target Godot <version>

**Fixed (n)**
- file.gd:12: what was wrong → what you changed. [rule id, if one fits]

**Needs you (n)**
- file.gd:30: what needs a decision, and why you did not decide it

**How this was checked:** unverified. Read by hand against the references; no tool ran.
```

Leave a section out when it is empty. Never write `statically-verified` or `engine-verified` when no tool ran.

## Pasted code

Fix the pasted code and show the result as a changed block, not as a patch to a project you cannot see. Say which version you assumed. If a fix needs something outside the paste (an input action, an autoload, a node that must exist in the scene), say which, and do not invent it.

## Godot 3 projects

`config_version=4` means the project is Godot 3. Almost every rule here is about Godot 4, and the engine check does not apply.

- Say that the project is Godot 3 before you do anything else.
- Do not port it unasked. A port changes the whole project, and it can fail in ways one file does not show.
- If the user wants a port, read `godot3-to-4.md`. For a whole project, Godot 4's own converter exists (`--convert-3to4` on the command line). Run it on a copy of the project, never on the original, and read what it did before anything is kept.
- If the user only wants a Godot 3 script reviewed, review it as Godot 3 code and leave the Godot 4 names out of it.
