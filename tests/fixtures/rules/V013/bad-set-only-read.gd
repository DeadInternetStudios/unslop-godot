#! godot 4.3
extends Node3D

# Godot 4 takes `flags_unshaded` when a script sets it, and fails when a script reads it.

func _ready() -> void:
	var mat := StandardMaterial3D.new()
	mat.flags_unshaded = true  #~ V012
	var seen = mat.flags_unshaded  #~ V013
	if mat.flags_transparent:  #~ V013
		print(seen)
