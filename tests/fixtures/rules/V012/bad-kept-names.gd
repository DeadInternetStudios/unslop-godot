#! godot 4.3
extends Node3D

# Godot 3 names that the engine still takes when a script sets them. They are advice, not errors.

func _ready() -> void:
	var mat := StandardMaterial3D.new()
	mat.flags_unshaded = true  #~ V012
	mat.params_cull_mode = BaseMaterial3D.CULL_DISABLED  #~ V012
	mat.emission_energy = 2.0  #~ V012
	var label := Label.new()
	label.align = HORIZONTAL_ALIGNMENT_CENTER  #~ V012
	var shape := RectangleShape2D.new()
	shape.extents = Vector2(8, 8)  #~ V012
	var half = shape.extents
	print(mat, label, half)
