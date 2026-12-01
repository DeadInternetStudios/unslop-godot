extends Node2D

const Bat := preload("res://bat.tscn")


func spawn() -> void:
	var bat := Bat.instantiate()
	add_child(bat)
