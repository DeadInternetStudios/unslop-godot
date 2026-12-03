#! godot 4.3
extends Node

func _ready():
	yield(get_tree(), "timeout")  #~ V002
	await get_tree().tree_changed
	await get_tree().physics_frame
	await get_tree().process_frame
