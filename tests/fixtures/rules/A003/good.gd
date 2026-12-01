#! godot 4.3
extends Node

var alive: bool = true
var target = null
var names: Array = []
var table: Dictionary = {}
var none_count := 0

func helper(x):
	return x * 2

func _ready() -> void:
	if target == null:
		print("none")
	var half = 10 / 3
	var text = "alive: %s" % alive
	var squares = []
	for i in range(5):
		squares.append(i * i)
	if len(squares) > 2 and not alive or half > 1:
		print(text, squares, half, none_count)
	elif squares.is_empty():
		print("empty")
	# Words in comments and strings are not code: None, True, def, f"x"
	print("None True False def")
