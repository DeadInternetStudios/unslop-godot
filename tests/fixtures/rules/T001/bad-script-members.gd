#! godot 4.3
extends Node

class Enemy:
	var hp = 10
	var speed: float = 3.0

	func label():
		return "enemy"

	func power() -> int:
		return 1

func _ready():
	var e := Enemy.new()
	var a := e.hp  #~ T001
	var b := e.speed
	var c := e.label()  #~ T001
	var d := e.power()
	print(a, b, c, d)
