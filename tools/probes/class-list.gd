extends SceneTree
# Print every class the engine registers, with its parent. Nothing is instantiated.
# tools/engine-classes.mjs compares the list with the facts of the engine's own version.

func _init() -> void:
	var names := ClassDB.get_class_list()
	names.sort()
	for n in names:
		print("CLASS|", n, "|", ClassDB.get_parent_class(n))
	quit()
