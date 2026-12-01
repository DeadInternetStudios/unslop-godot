#! godot 4.3
extends Node

# Both forms are valid 4.x. The Callable form and signal.emit() are only a matter of taste.
signal died

@onready var button: Button = $Button

func _ready():
	button.connect("pressed", _on_pressed)
	connect("died", _on_died)
	emit_signal("died")

func _on_pressed():
	print("pressed")

func _on_died():
	print("died")
