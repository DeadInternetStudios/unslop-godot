#! godot 4.3
extends Node

var holder = Node.new()
var text = "abc"
@onready var pivot = get_node("Pivot")

func _ready():
	var a := holder.get_child_count()
	var b := text.length()
	var c := pivot.get_child_count()
	var v = Vector2(1, 2)
	var l := v.length()
	var arr = [1]
	var n := arr.size()
	var dict = {}
	var z := dict.size()
	print(a, b, c, l, n, z)
