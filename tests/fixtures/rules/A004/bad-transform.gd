#! godot 4.3
extends CharacterBody2D

var target: Node2D

func _ready():
	transform.position = Vector2(10, 10)  #~ A004
	var d = target.transform.position  #~ A004
	transform.Translate(Vector2.right)  #~ A004, A004
	print(d, transform.childCount)  #~ A004
	print(target.gameObject, target.CompareTag("enemy"))  #~ A004, A004
