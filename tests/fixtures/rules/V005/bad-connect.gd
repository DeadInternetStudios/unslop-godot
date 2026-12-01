#! godot 4.3
extends Node

@onready var timer: Timer = $Timer
@onready var button: Button = $Button

func _ready():
	timer.connect("timeout", self, "_on_timeout")  #~ V005
	button.connect("pressed", self, "_on_pressed", [1, 2])  #~ V005
	button.connect("pressed", self, "_on_pressed", [], CONNECT_ONE_SHOT)  #~ V005
	button.disconnect("pressed", self, "_on_pressed")  #~ V005
	if button.is_connected("pressed", self, "_on_pressed"):  #~ V005
		pass
	connect("tree_exited", self, "_on_exit")  #~ V005

func _on_timeout():
	pass

func _on_pressed(a = 0, b = 0):
	pass

func _on_exit():
	pass
