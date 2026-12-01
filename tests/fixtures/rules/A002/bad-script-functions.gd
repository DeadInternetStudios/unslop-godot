#! godot 4.3
class_name Counter
extends Node

func add(a: int, b: int = 1) -> int:
	return a + b

func reset() -> void:
	pass

func _ready() -> void:
	add()  #~ A002
	add(1, 2, 3)  #~ A002
	reset(0)  #~ A002
	self.add(1, 2, 3)  #~ A002
	var other := Counter.new()
	other.add()  #~ A002
