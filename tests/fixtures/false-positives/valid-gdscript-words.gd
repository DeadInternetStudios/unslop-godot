#! godot 4.3
extends Node

# len, range, str, pass, elif, not, and, or: all GDScript.
func _ready():
	var items = [1, 2, 3]
	if len(items) == 0:
		pass
	elif not (len(items) > 5 and items[0] == 1) or str(items[1]) == "2":
		for i in range(len(items)):
			print(str(i), items[i])
