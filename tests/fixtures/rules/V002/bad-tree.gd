#! godot 4.3
extends Node

func _ready():
	yield(get_tree(), "timeout")  #~ V002
	yield(get_tree(), "tree_changed")  #~ V002
	yield(get_tree(), "physics_frame")  #~ V002
	yield(get_tree(), "idle_frame")  #~ V002
