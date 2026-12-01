#! godot 4.3
extends Node2D

var count = 0
var speed = 5f  #~ A004

func _ready():
	count++  #~ A004
	var v = new Vector2(1, 2)  #~ A004
	var t = this.position  #~ A004
	print(v, t)
