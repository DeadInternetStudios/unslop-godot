#! godot 4.3
extends CharacterBody2D

func _physics_process(delta: float) -> void:
	move_and_slide()

func _process(delta):
	print(delta)

func _ready() -> void:
	print("ready")

func _input(event: InputEvent) -> void:
	print(event)

func _unhandled_input(event: InputEvent):
	pass

func _enter_tree() -> void:
	pass
