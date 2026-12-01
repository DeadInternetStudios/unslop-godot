#! godot 4.3
extends Node2D

func _ready() -> void:
	var weight: float = lerp(1.0, 2.0)  #~ A002
	var tween := create_tween()
	tween.tween_property(self, "position", Vector2.ONE)  #~ A002
	var label := Label.new()
	add_child(label, true, 1, 2)  #~ A002
	label.add_child()  #~ A002
	print(randf_range(1.0))  #~ A002
	var dir := Vector2.ZERO.lerp(Vector2.ONE)  #~ A002
	var timer := get_tree().create_timer()  #~ A002
	print(weight, dir, timer)
