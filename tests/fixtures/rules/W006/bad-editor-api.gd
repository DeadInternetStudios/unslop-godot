extends Node

func show_selection() -> void:
	var selection := EditorInterface.get_selection()  #~ W006
	for node in selection.get_selected_nodes():
		print(node)
