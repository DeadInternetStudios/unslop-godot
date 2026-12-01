#! godot 4.0
extends Node

# Removed in 4.1, so it is correct while the project targets 4.0.
@onready var agent: NavigationAgent3D = $NavigationAgent3D

func _ready():
	agent.ignore_y = false
