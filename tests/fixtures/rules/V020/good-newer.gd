#! godot 4.7
extends Node

# The same syntax as bad.gd, in a project that targets a version that has it.
static var counter = 0
var scores: Dictionary[String, int] = {}

func _ready():
	for x: int in [1, 2, 3]:
		print(x)
	match counter:
		var n when n > 3:
			print("big")
		_:
			print("small")

func collect(...args):
	return args

@export_storage var saved = 1
