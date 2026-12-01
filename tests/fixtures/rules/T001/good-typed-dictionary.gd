#! godot 4.4
extends Node

var prices: Dictionary[String, int] = {"apple": 1}

func _ready():
	var apple := prices["apple"]
	var total := apple * 2
	print(total)
