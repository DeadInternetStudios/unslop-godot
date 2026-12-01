#! godot 4.3
class_name Calls
extends Node2D

signal done(value)

func add(a: int, b: int = 1) -> int:
	return a + b

func _ready() -> void:
	print(1, 2, 3)
	var biggest = max(1, 2, 3)
	var text := str(1, 2)
	var tween := create_tween()
	tween.tween_property(self, "position", Vector2.ONE, 1.0)
	var label := Label.new()
	add_child(label)
	add_child(label, true)
	add_child(label, true, 1)
	var sum := add(1) + add(1, 2)
	call("add", 1, 2)
	callv("add", [1])
	emit_signal("done", 1, 2, 3)
	done.emit(1, 2)
	var f := func(x): return x
	f.call(1)
	print(biggest, text, sum)

func _process(delta: float) -> void:
	var anything = get_child(0)
	anything.whatever(1, 2, 3)

func unknown_receiver(thing) -> void:
	thing.add_child(1, 2, 3, 4, 5)
	thing.lerp(1)
