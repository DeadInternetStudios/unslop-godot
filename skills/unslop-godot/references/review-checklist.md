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

## How to word a judgment finding

- One sentence on the problem, one on what it causes, one on the alternative, and the docs link for the project's version.
- Mark it as judgment. Never present it as a bug unless it is one.
- Offer, do not impose: "Want me to convert `ItemData` from a Node to a Resource? It is about 20 lines."
- Style is out of scope unless the user asked for it. Do not rename, reformat or reorder code that works.

## Where each kind of mistake is explained

- `references/slop-catalog.md`: every rule with an example and its fix.
- `references/version-cheatsheet.md`: what each Godot version added, removed or deprecated.
- `references/false-positives.md`: code that looks wrong and is right. Check it before you flag anything.
- `references/domains/`: one page per area (physics, input, UI, saving and so on). Read the page for the code you are reviewing.
