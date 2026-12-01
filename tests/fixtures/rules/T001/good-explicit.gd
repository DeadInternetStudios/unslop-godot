#! godot 4.3
extends Node

var stats = {"hp": 5}
var items: Array = [1, 2, 3]

func _ready():
	var hp = stats["hp"]
	var first: int = items[0]
	var other: Variant = stats.get("hp")
	var clamped: float = clamp(3.0, 0.0, 1.0)
	var text: String = $Label.text
	print(hp, first, other, clamped, text)
