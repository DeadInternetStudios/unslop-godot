#! godot 4.3
extends Node2D

@export var bullet: PackedScene
var rb

func _ready():
	rb = GetComponent<RigidBody2D>()  #~ A004
	Debug.Log("ready")  #~ A004
	var e = Instantiate(bullet)  #~ A004
	e.position = global_position
	Destroy(e)  #~ A004
	var z = FindObjectOfType<Node2D>()  #~ A004
	print(z)
