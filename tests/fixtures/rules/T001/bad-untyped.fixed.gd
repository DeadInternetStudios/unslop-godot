#! godot 4.3
extends Node

var speed = 100
@export var damage = 5.0
var target

func _ready():
	var a = speed
	var b = speed * 2
	var c = damage + 1.0
	var local = 3
	var d = local
	var e = -speed
	var f = speed > 5
	var g = self.speed
	var h = target.get_child_count()
	print(a, b, c, d, e, f, g, h)

func hit(amount, who):
	var total = amount * 2
	var kind = who.name
	return total + str(kind).length()

func each(items: Array, table: Dictionary):
	for item in items:
		var n = item.hp
		print(n)
	for key in table:
		var k = key
		print(k)
