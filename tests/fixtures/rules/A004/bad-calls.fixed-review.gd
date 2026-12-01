#! godot 4.3
extends Node2D

@export var bullet: PackedScene
var rb

func _ready():
	rb = GetComponent<RigidBody2D>()  #~ A004
	print("ready")
	var e = bullet.instantiate()
	get_tree().current_scene.add_child(e)
	e.position = global_position
	e.queue_free()
	var z = FindObjectOfType<Node2D>()  #~ A004
	print(z)
