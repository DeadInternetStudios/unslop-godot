extends Node2D

const Bat := preload("res://bat.tscn")


func _ready() -> void:
	add_child(Bat.instantiate())
