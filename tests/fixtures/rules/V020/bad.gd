#! godot 4.0
extends Node

static var counter = 0  #~ V020
var scores: Dictionary[String, int] = {}  #~ V020

func _ready():
	for x: int in [1, 2, 3]:  #~ V020
		print(x)
	match counter:
		var n when n > 3:  #~ V020
			print("big")
		_:
			print("small")

func collect(...args):  #~ V020
	return args

@export_storage var saved = 1  #~ V020
