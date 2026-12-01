#! godot 4.3
extends Node2D

func get_name() -> String:  #~ T019
	return "enemy"

func queue_free():  #~ T019
	hide()

func add_child(node):  #~ T019
	pass
