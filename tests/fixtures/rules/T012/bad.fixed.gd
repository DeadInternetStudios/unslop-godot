#! godot 4.3
extends CharacterBody2D

func _physics_process(delta: float):
	move_and_slide()

func _process(delta: float):
	print(delta)

func _ready():
	print("ready")

func _input(event: InputEventKey):  #~ T012
	print(event)

func _unhandled_input(event: InputEventMouseButton) -> bool:  #~ T012, T012
	return true

func _enter_tree() -> int:  #~ T012
	return 0
