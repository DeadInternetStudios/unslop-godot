# Review checklist

Read this in step 4 of SKILL.md, after `scan` and `check`. It is for what no tool can see.

Apply it only to code the AI wrote or changed in this task. For older code, say at most one line: "I also noticed X in code I did not touch. Want me to look?"

## Ask these about every changed function

1. **Time.** Does anything change on every frame: a position, a rotation, an alpha, a counter? Is it scaled by `delta` exactly once? (`D001` to `D006`)
2. **Physics.** Is a physics body moved outside `_physics_process`? Does a physics signal handler (`body_entered`, `area_entered`) switch `monitoring` or a shape's `disabled`, or add and remove bodies? That needs `set_deferred()` or `call_deferred()`. (`R001`, `D004`)
3. **Lifetime.** Can this node be freed while something waits on it: an `await`, a Tween, a Timer, a thread? After an `await`, is the node still in the tree? Does `queue_free()` come before code that still reads the node?
4. **Wiring.** Is each signal connected once, in one place (code or the editor, not both)? Does every connected method exist and take the arguments the signal sends? (`R005`)
5. **Names.** Do the input actions, node paths, groups, autoloads and `res://` files that the code names exist in this project? (`R002`, `R003`, `R012`) A name the AI made up fails quietly: an unknown action is never pressed.
6. **Version.** Does every API exist in the project's version? When unsure, run `unslop lookup <Name>`. Never fix a missing API with another name you remember. (`V010`, `V011`)
7. **Types.** Is `:=` used on something the engine cannot type: a parameter without a type, a value from `get_node()`, `JSON`, an untyped Array or Dictionary? Is a node reference declared without `@onready`? Is an `@export` var left without a type? (`T001`)
8. **Shape.** Is this a Node only because the AI defaults to Nodes? A script that only stores values (an item, an enemy's stats) is lighter as a `Resource`, and editable in the inspector. Does a child reach up or sideways in the tree with long paths? Signals up, calls down.
9. **Honesty.** Is a function a stub presented as done (`pass # TODO`, a fake return value, `print("Saving...")` instead of saving)? Are there debug leftovers (a test key that gives every item, print spam)? Say so plainly in the report.
10. **Shipping.** Is the game going to a store? Then the build gets tested, not just the code: can the player quit from a menu, is a save under `user://` where the cloud can sync it, is a real feature hidden behind `OS.is_debug_build()`, does the export preset encrypt the data, does anything open another store. The `W` and `X` rules scan for these; `export-platforms.md` lists the rest. (`X011` to `X015`, `W006`)

## How to word a judgment finding

- One sentence on the problem, one on what it causes, one on the alternative, and the docs link for the project's version.
- Mark it as judgment. Never present it as a bug unless it is one.
- Offer, do not impose: "Want me to convert `ItemData` from a Node to a Resource? It is about 20 lines."
- Style is out of scope unless the user asked for it. Do not rename, reformat or reorder code that works.

<!-- unscanned:start -->
## Also look for (no scanner checks these)

42 mistakes take judgment, so no rule scans for them. Read the page for the area you are reviewing. `unslop-godot explain <ID>` says which page an ID belongs to.

- `references/domains/architecture.md`
  - B001 Defensive null checks everywhere
  - B002 has_method() / call("…") duck typing between your own classes
  - B003 Manager/singleton for everything
  - B004 Event bus for parent–child communication
  - B005 Abstract base classes / "interfaces" with one implementation
  - B006 Over-engineered state machines
  - B007 Object pools without measurement
  - B008 Re-implementing engine features
  - B009 Comment noise
  - B010 Placeholder/stub code presented as done
  - B011 Debug leftovers
  - B012 Duplicate logic copy-pasted across enemy scripts
  - B014 Magic numbers for layers, speeds, timings scattered
  - B015 Unused signals, variables, functions
  - S005 Stringly-typed calls
  - S006 God script
  - S007 Building static scenes in code
  - S008 Repeated lookups in hot paths
  - S009 Loading in hot paths
  - S010 Untyped code
  - S011 Signal spaghetti through get_tree().root
  - S012 Groups vs signals vs direct calls
  - S013 Child classes reaching into parents and vice versa
  - S014 Logic in UI scripts
  - S015 Scene dependencies on external context
- `references/domains/gdscript-traps.md`
  - T020 Initializer order surprises
  - T021 Copy vs reference for Arrays and Dictionaries
- `references/domains/physics-movement.md`
  - Y003 Tunneling (fast objects pass through walls)
  - Y009 Composite colliders for tiles
  - Y010 Physics "spiral of death"
  - Y011 Physics isn't deterministic
  - Y013 Large worlds
- `references/domains/resources-data.md`
  - K003 Dictionary-typed "structs"
  - K004 preload vs load
  - K005 Loading screens done wrong
  - K006 Cyclic references between RefCounted objects leak
- `references/domains/saving-files.md`
  - K011 Non-atomic saves
  - K012 No save versioning
  - K014 Settings in JSON instead of ConfigFile
- `references/domains/scene-lifecycle.md`
  - L004 _ready used as "reset"
- `references/domains/ui.md`
  - U007 Gamepad/keyboard can't navigate menus
  - U008 Theme overrides everywhere
<!-- unscanned:end -->

## Where each kind of mistake is explained

- `references/slop-catalog.md`: every rule with an example and its fix.
- `references/version-cheatsheet.md`: what each Godot version added, removed or deprecated.
- `references/false-positives.md`: code that looks wrong and is right. Check it before you flag anything.
- `references/domains/`: one page per area (physics, input, UI, saving and so on). Read the page for the code you are reviewing.
