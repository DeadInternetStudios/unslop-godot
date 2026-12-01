#! godot 4.3
extends Node

var items = [
	"one",
	"two",
]

func _ready():
	print("tab")
	if true:
		print("two tabs")
	var text = "a" + \
			"b"
	print(items, text, max(1,
			2))
	print(max(3,
		  4))
