#! godot 4.3
extends Node

@onready var timer: Timer = $Timer
@onready var button: Button = $Button

func _ready():
	timer.connect("timeout", _on_timeout)
	button.connect("pressed", _on_pressed.bind(1, 2))
	button.connect("pressed", _on_pressed, CONNECT_ONE_SHOT)
	button.disconnect("pressed", _on_pressed)
	if button.is_connected("pressed", _on_pressed):
		pass
	connect("tree_exited", _on_exit)

func _on_timeout():
	pass

func _on_pressed(a = 0, b = 0):
	pass

func _on_exit():
	pass
