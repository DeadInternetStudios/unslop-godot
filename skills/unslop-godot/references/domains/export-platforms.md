# Export and platforms

Read this when the user says it "works in the editor but not in the build", or the code has platform-specific parts.

## Works in the editor, broken in the export

| Cause | Fix |
|---|---|
| writing to `res://` | write to `user://` (see `saving-files.md`) |
| a `res://` path with the wrong case. Windows and macOS ignore case. Linux, Android, the web and the `.pck` do not. | use the exact case, and lowercase file names |
| non-resource files (`.txt`, `.cfg`, custom data) are not in the build | add them in the export preset, under "Filters to export non-resource files/folders" |
| listing `res://` folders | `ResourceLoader.list_directory()` (4.4 and newer), or an explicit list |
| work done inside `assert()` | move it out of the assert |
| editor classes in game code | guard or remove them |
| code that assumes the editor's feature tags | `OS.has_feature("editor")` is true only in the editor. A build has the tags of its export preset. |
| code that behaves differently under `OS.is_debug_build()` | test both paths |

## Web

- Threads need the host to send the cross-origin isolation headers. Without threads audio plays as samples, and some things differ.
- The microphone and some other APIs need HTTPS.
- Bus effects do nothing in sample playback (see `audio.md`).
- Do not edit the exported HTML. It is made again at every export. Use a custom HTML shell.
- A big `.pck` or `.wasm` loads slowly when the host does not compress it.

## Mobile

- Android needs the INTERNET permission for any networking.
- Lighting per vertex is the default on mobile, so the `light()` function of a shader does not run.
- Use the Mobile or Compatibility renderer. The iOS simulator only supports Compatibility.
- Touch arrives as `InputEventScreenTouch` and `InputEventScreenDrag`. Mouse-only input is not enough for more than a click.

## Desktop

- A macOS build that is not signed and notarized is blocked by Gatekeeper after a download.
- A Windows icon needs all sizes inside the `.ico`.
- A `.app` bundle exported from Windows does not have the executable flag set.

## Dedicated servers

Stripping the visuals with the server export mode can remove files that a scene still names, and such a scene then does not load.
