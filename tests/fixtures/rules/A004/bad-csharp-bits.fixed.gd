#! godot 4.3
extends Node2D

var count = 0
var speed = 5.0

func _ready():
	count += 1
	var v = Vector2(1, 2)
	var t = self.position
	print(v, t)
