#! godot 4.8
#! engine: runtime
extends Node3D
func _enter_world() -> void:  #~ V014
	print("register with world")

func _exit_world() -> void:  #~ V014
	print("detach from world")
