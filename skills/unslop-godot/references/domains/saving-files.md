# Saving, loading and files

Read this when the code uses `FileAccess`, `DirAccess`, `ConfigFile`, `JSON`, `ResourceSaver` or any path.

## Paths

| Prefix | Meaning | Writable in an exported game |
|---|---|---|
| `res://` | the project's files, packed into the `.pck` | no |
| `user://` | a folder for the user's data (`OS.get_user_data_dir()`) | yes |
| an absolute path | anywhere on the machine | depends on the platform, avoid for saves |

## Writing to `res://`

It works in the editor and fails in the exported game, where `res://` is read-only. The AI writes this constantly.

```gdscript
var f := FileAccess.open("user://save.json", FileAccess.WRITE)
```

The same applies to `ConfigFile.save()`, `ResourceSaver.save()` and `DirAccess.make_dir*` with a `res://` path. Editor tools and `EditorScript` code that writes to `res://` on purpose are fine.

## Opening can fail

`FileAccess.open()` returns `null` when it fails, and the next call on it crashes. The first launch has no save file, so a missing file is the normal case. `JSON.parse_string()` returns `null` for bad text, so check the type of what you get:

```gdscript
func load_game() -> Dictionary:
	if not FileAccess.file_exists("user://save.json"):
		return {}
	var f := FileAccess.open("user://save.json", FileAccess.READ)
	if f == null:
		push_error("Cannot open save: %s" % error_string(FileAccess.get_open_error()))
		return {}
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	return parsed if parsed is Dictionary else {}
```

## JSON does not keep types

JSON has one kind of number, and `JSON.stringify()` writes them all as floats.

- An `int` comes back as a `float`. `match` on it fails and `str(level)` prints `3.0`. Convert with `int(data["level"])`.
- Dictionary keys that were integers come back as strings. `{5: "sword"}` becomes `{"5": "sword"}`, and `inventory[5]` finds nothing.
- `Vector2`, `Color` and `Rect2` become strings and do not turn back by themselves.
- `INF` is written as `1e99999`.

Convert on load, or use `JSON.from_native()` and `JSON.to_native()` (4.4 and newer) which keep the Godot types, or use `ConfigFile` or `store_var()`, which keep types.

## Safety

- `get_var(true)`, `bytes_to_var_with_objects()` and `store_var(value, true)` can bring objects with code back. Never use them on data the user did not make themselves: a download, a mod, the network.
- A save written as `.tres` and read with `load()` can name a script, so a changed file can run code. That is fine for a single-player save the user owns. Say it once, and do not block the code.

## Smaller points

- **A crash during a write** ruins the only copy. Write `user://save.tmp`, close it, then `DirAccess.rename_absolute()` to the real name.
- **No version in the save.** Put `"version": 1` in it. It is only useful once the format changes, so do not add machinery for it.
- **Listing `res://` in an export.** `DirAccess.get_files_at("res://levels")` works in the editor. In an export the files are listed under their imported names, so "load every level in this folder" breaks. Use `ResourceLoader.list_directory()` (4.4 and newer), or keep a list.
- **Settings** belong in a `ConfigFile` (`get_value(section, key, default)`) more than in hand-made JSON.
- **Paths:** build them with `path_join()`, and use `ProjectSettings.globalize_path()` only when the path goes to the operating system.
