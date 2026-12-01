extends Node2D

const Goblin := preload("res://goblin.tscn")


func spawn() -> void:
	var goblin := Goblin.instantiate()
	goblin.stats = goblin.stats.duplicate()
	add_child(goblin)
