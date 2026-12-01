extends Node2D

const Bat := preload("res://bat.tscn")


func _ready() -> void:
	for i in 5:
		var bat := Bat.instantiate()
		bat.position.x = i * 40
		add_child(bat)
