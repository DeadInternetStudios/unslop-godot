#! godot 4.3
extends Node

var alive: bool = True  #~ A003
var target = None  #~ A003
var names: list = []  #~ A003
var table: dict = {}  #~ A003

def helper(self, x):  #~ A003
	return x * 2

func _ready() -> None:  #~ A003
	if target is None:  #~ A003
		print("none")
	var half = 10 // 3  #~ A003
	print(f"alive: {alive}")  #~ A003
	var squares = [i * i for i in range(5)]  #~ A003
	print(squares, half)
