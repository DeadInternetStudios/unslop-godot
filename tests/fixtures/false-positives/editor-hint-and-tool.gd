#! godot 4.3
@tool
extends Node2D

# A tool script may use editor APIs, inside the editor-hint check.
func _process(delta):
	if Engine.is_editor_hint():
		var selection = EditorInterface.get_selection()
		print(selection)
