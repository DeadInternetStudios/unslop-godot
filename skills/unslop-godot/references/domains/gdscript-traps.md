# GDScript traps

Read this when the code uses typing, `match`, lambdas, arrays and dictionaries, setters or `await`. These are mistakes that parse fine or fail only in one place.

## Things that run differently than they read

- **`assert()` is removed from exported games.** Anything inside it does not happen there. `assert(inventory.remove_item(item))` removes the item in the editor and not in the release. Call it first, assert on the result.
- **A setter that calls a function that assigns the property runs the setter again.** Inside `set(value):` the assignment `health = value` writes the field. A helper that does `health = clampi(v, 0, max_health)` goes through the setter and loops without end. Clamp inside the setter.
- **`match` compares types as well.** `1` does not match `1.0`. Numbers that come back from JSON are floats, so `match data["level"]:` with integer patterns never matches. Write `match int(data["level"]):`. A `String` and a `StringName` do match each other.
- **Values of a named enum are not global.** Write `State.IDLE`. Only an enum without a name puts its values into the script.
- **A lambda copies the locals it uses when it is made.** `button.pressed.connect(func(): count += 1)` changes the lambda's copy, and `count` outside stays 0. Use a member variable.
- **`Array` and `Dictionary` are shared, not copied.** `var snapshot := inventory.items` keeps changing with the inventory. Use `duplicate()`, and `duplicate(true)` for nested data.
- **Removing from a container inside a `for` over it skips items.** Loop over a copy, or collect and remove afterwards.
- **`==` on floats is almost never true after arithmetic.** Use `is_equal_approx()`, `is_zero_approx()`, or a distance with a small margin.
- **`String.to_int()` accepts garbage.** It drops characters that are not digits, so `"x1y2z3".to_int()` is 123. Check with `is_valid_int()` before you trust player or file input.

## Typing

- `:=` needs a value Godot can give a type. `var x := dict["k"]` and `var hp := player.get_meta("hp")` are errors (T001), because both give a Variant. Write `var x: int = dict["k"]`.
- `var enemies: Array[Enemy] = get_tree().get_nodes_in_group("enemies")` is an error because the engine returns an `Array[Node]`. Declare the array and use `assign()`.
- Tile coordinates are `Vector2i`. Passing a `Vector2` where a cell is expected truncates or fails.
- Type every `@export`: `@export var target: Node2D`, not `= null`. A node that is exported has to be assigned in the inspector, or it is `null` at run time.

## Names

- A method that has the name of an engine method does not replace it. `func queue_free():` in a script is not called by the engine. Use another name (`die()`). Only the virtual methods (`_ready`, `_process`, `_draw`, and so on) are meant to be overridden.
- `class_name` puts a global name into the project. Two scripts with the same one are an error, and so is a name that an engine class already uses. Add it to scripts other scripts use, and leave it off the others.

## `await`

- `await` waits for a signal or a coroutine. It does not move work to another thread: `await heavy()` still freezes the frame.
- A coroutine called without `await` starts and goes on in the background. That is right sometimes, and a bug when the next line needs its result.
- After a long `await` the node can be gone. Check `is_instance_valid(self)` or `is_inside_tree()` before the next line uses it.

## Not worth fixing

`print()` in a function that runs a few times, a `:=` with an obvious type (`var speed := 200.0`), a class-level initializer that reads a later member only in code that nobody calls. Do not flag them unless the user asked for strict review.
