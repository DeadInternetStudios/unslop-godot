#! godot 4.3
extends Node

@onready var agent: NavigationAgent3D = $NavigationAgent3D

func _ready():
	agent.keep_y_velocity = true
	print(NOTIFICATION_READY)
