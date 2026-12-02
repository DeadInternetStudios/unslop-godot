#! godot 4.2
extends Control

# Godot 4.3 takes `align` and `valign` for old projects. Godot 4.2 does not.

func _ready() -> void:
	var label := Label.new()
	label.align = HORIZONTAL_ALIGNMENT_CENTER  #~ V010
	label.valign = VERTICAL_ALIGNMENT_CENTER  #~ V010
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
