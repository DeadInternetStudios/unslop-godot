#! godot 4.3
extends Node

var alive: bool = true
var target = null
var names: Array = []
var table: Dictionary = {}

def helper(self, x):  #~ A003
	return x * 2

func _ready() -> void:
	if target == null:
		print("none")
	var half = 10 // 3  #~ A003
	print(f"alive: {alive}")  #~ A003
	var squares = [i * i for i in range(5)]  #~ A003
	print(squares, half)
