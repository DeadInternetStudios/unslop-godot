#! godot 4.3
extends CharacterBody2D

func _physics_process():  #~ T012
	move_and_slide()

func _process(delta, extra):  #~ T012
	print(delta)

func _ready(delta):  #~ T012
	print("ready")

func _input(event: InputEventKey):  #~ T012
	print(event)

func _unhandled_input(event: InputEventMouseButton) -> bool:  #~ T012, T012
	return true

func _enter_tree() -> int:  #~ T012
	return 0
