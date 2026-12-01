#! godot 4.3
extends Node

var stats = {"hp": 5, "name": "slime"}
var items: Array = [1, 2, 3]
var scores := {"a": 1}

func _ready():
	var hp = stats["hp"]
	var first = items[0]
	var a = scores["a"]
	var fresh := {"x": 1}
	var x = fresh["x"]
	var y = fresh.x
	var data = JSON.parse_string("{}")
	var last = items.pop_back()
	var other = stats.get("hp")
	var pick = [1, 2].pick_random()
	var nested = fresh.values()[0]
	print(hp, first, a, x, y, data, last, other, pick, nested)
