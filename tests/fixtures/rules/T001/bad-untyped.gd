#! godot 4.3
extends Node

var speed = 100
@export var damage = 5.0
var target

func _ready():
	var a := speed  #~ T001
	var b := speed * 2  #~ T001
	var c := damage + 1.0  #~ T001
	var local = 3
	var d := local  #~ T001
	var e := -speed  #~ T001
	var f := speed > 5  #~ T001
	var g := self.speed  #~ T001
	var h := target.get_child_count()  #~ T001
	print(a, b, c, d, e, f, g, h)

func hit(amount, who):
	var total := amount * 2  #~ T001
	var kind := who.name  #~ T001
	return total + str(kind).length()

func each(items: Array, table: Dictionary):
	for item in items:
		var n := item.hp  #~ T001
		print(n)
	for key in table:
		var k := key  #~ T001
		print(k)
