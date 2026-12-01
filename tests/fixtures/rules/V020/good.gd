#! godot 4.0
extends Node

# Everything here exists in 4.0.
var scores: Dictionary = {}

static func double(x):
	return x * 2

func _ready():
	for x in [1, 2, 3]:
		print(x)
	match scores.size():
		0:
			print("none")
		_:
			print("some")

func collect(args: Array):
	return args

@export var saved = 1
