# Diagnosing Godot 4.8 regressions

Use this page when moving a project to 4.8, keeping a 4.7 build working, or investigating a feature that loads but does nothing. Check the [4.8 migration guide](https://docs.godotengine.org/en/4.8/tutorials/migrating/upgrading_to_godot_4.8.html) for the full list and the [release notes](https://godotengine.org/releases/4.8/) for feature context.

## Compare first

Run these in the project directory using the skill's CLI. Pick the line that fits.

```sh
unslop upgrade --to 4.8                         # before changing the target
unslop upgrade --from 4.7 --to 4.8              # after changing it
unslop upgrade --to 4.8 --fail-on warning       # fail CI on new warnings too
unslop upgrade --from 4.7 --to 4.8 --engine     # trusted code, both stable builds installed
```

- A minor selects its latest bundled patch. Use explicit patches for a narrower comparison. The command rejects missing versions, a damaged project file and a Godot 3 baseline. `unslop facts` lists the choices.
- The two scans use the same files on disk and the same project filters. `+` means the target reports a finding the baseline lacked. `-` means only the baseline reported it. Inspect the location on both sides. A class that becomes available may reveal a second issue in its arguments or properties. For an actual historical comparison, also review the changes made during conversion.
- With `--engine`, each matching stable engine loads its own temporary copy. Set `UNSLOP_GODOT` and `GODOT_BIN` to the two executables if necessary. Message text can change between releases. Correlate by path, line and `explained_by` before counting a message as a separate bug. One parse error can mask the next. Neither engine plays the scene.
- Check `unloaded` and `suppressed` on both engine runs before claiming a clean load. The checker does not start autoloads, so a valid reference can block a script from loading. If a dependency is missing, check `ignored_dirs` for dynamically constructed paths into folders with a `.gdignore`.
- `--json` returns `introduced`, `existing` and `no_longer_reported` under `static` and, when run, `engine`. An exit of 0 can coexist with old errors. Exit 1 means new findings at the threshold (default error) or incomplete parsing. Exit 2 means the comparison could not finish. An assessment leaves no report session behind.

## When both engines load the game

### A 3D effect stopped initializing or cleaning up · V014

Godot 4.8 stopped invoking `Node3D._enter_world()` and `_exit_world()`. Trace explicit calls first. On a 4.8-only target, move the work into the matching branch of the **existing** notification handler. On a shared 4.7/4.8 branch, rename the old methods to ordinary helpers to avoid executing both paths on 4.7.

```gdscript
func _notification(what: int) -> void:
    match what:
        NOTIFICATION_ENTER_WORLD:
            _register_effect()
        NOTIFICATION_EXIT_WORLD:
            _unregister_effect()
```

Use the project's helper names. Enter, leave and reenter the world while counting registrations and removals. Check inherited handlers before adding another. Tree entry and world entry can occur at different times.

### Fullscreen flashes or seems stuck · V015, R002

Test a standalone window. Compare the shortcut with the actual action in `project.godot`. In 4.8 the main window handles `ui_toggle_fullscreen` before node input, so marking a later event handled cannot undo that first toggle. On macOS inspect `ui_toggle_fullscreen.macos` too. A base action override can leave the macOS binding intact.

Choose one owner. For a native 4.8 shortcut, move any alternate keys such as F11 to the built-in action in Input Map before removing the script handler. To preserve scripted behavior across releases, turn off `display/window/size/enable_toggle_fullscreen_shortcut` on 4.8 and keep the custom action. Retest one press from each window mode and any alternate keys. Earlier releases need an explicit binding if the code uses that action name.

### A factory stopped spawning a registered class · V016

`ClassDB.can_instantiate()` now excludes global script classes. Keep it for native classes. For a dynamic script name, check `ProjectSettings.get_global_class_list()` and match the dictionary's `"class"` field. Check the script before constructing it. Registration alone does not guarantee that the script can instantiate or that its constructor takes zero arguments.

```gdscript
func find_factory_type(wanted: StringName) -> Script:
    for entry in ProjectSettings.get_global_class_list():
        if entry["class"] == wanted:
            var script := load(entry["path"]) as Script
            if script != null and script.can_instantiate():
                return script
    return null
```

For a known project class, use a typed reference such as `var item_type: Script = InventoryItem` and call `item_type.can_instantiate()`. Test a registered script, an abstract class and an unknown name.

## When parsing fails

- **Could not find base class · V017.** Check whether the base is declared inside the class trying to extend it. Extract the base and extend the new file by path. For nested classes a sibling may already be available. Preserve existing preload and constructor dependencies.
- **Class hides a native class · T027.** A custom `Trail3D` or `FuzzySearch` may now collide. Rename the project declaration and its references together. Inspect serialized types, string lookups and preload paths before accepting an experimental symbol rename.
- **Too many arguments · A002.** Compare `unslop lookup DisplayServer.get_display_safe_area --godot 4.7` with the 4.8 signature. A function can exist in both while the screen argument only works in one. Preserve the reason for the extra argument. Checking a version at runtime cannot protect a call the older parser rejects.

## When the result looks or sounds wrong

| Symptom | Evidence and next check |
|---|---|
| A trail is missing, or its length never changes | V010 checks stored classes too. On 4.8 inspect [Trail3D](https://docs.godotengine.org/en/4.8/classes/class_trail3d.html) emitting state, movement relative to `min_section_length`, and whether `limit_mode` uses `lifetime` or `max_length`. For teleport streaks, clear the trail at the discontinuity. |
| A button is silent or clicks twice | Check [BaseButton sounds](https://docs.godotengine.org/en/4.8/classes/class_basebutton.html), inherited Theme entries and `theme_override_sounds/pressed_sound` alongside signal handlers that call `play()`. Compare mouse, keyboard focus and a disabled press. V010 detects serialized theme sounds on older targets. |
| SpinBox shows an invalid value or lost its unit | [SpinBox.format](https://docs.godotengine.org/en/4.8/classes/class_spinbox.html#class-spinbox-property-format) gets one value. Try `"%s kg"` or `"%.1f%%"`. A nonempty format supersedes legacy prefix and suffix. V012 flags deprecation and U011 checks literal formats. Inspect translated and plural forms separately. |
| Texture memory is unchanged | V021 dates native settings. P004 checks incompatible renderer settings. Verify the running renderer, [streaming](https://docs.godotengine.org/en/4.8/classes/class_texturestreaming.html) enabled, imported streamed textures and a representative camera path. A headless load cannot measure GPU residency. |
| A blend space behaves differently | Keep serialized `triangles` data. A 4.8 save/reload with `auto_triangles = false` preserved a manual triangle. Check `get_triangle_count()` after reload before rebuilding with `add_triangle()`. |
| Editor UI, focus or gamepad behavior changed | Check main-screen assumptions now that ScriptEditor is an EditorDock. Compare saved focus strategy, unfocused joypad input and gyro calibration. New-project defaults do not prove an existing project changed. Inspect the actual settings and overrides. |

For a mixed-language upgrade, the scanner cannot certify C# or GDExtension code. Check the migration guide for the .NET 10 requirement and native member shadowing. Verify Android custom build paths separately. A clean static comparison is only evidence about the files and rules it covered.
