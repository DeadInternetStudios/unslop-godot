@tool
extends Node

func _process(_delta: float) -> void:
	if Engine.is_editor_hint():
		var selection := EditorInterface.get_selection()
		for node in selection.get_selected_nodes():
			print(node)
