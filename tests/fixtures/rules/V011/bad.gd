#! godot 4.3
extends Node

@onready var agent: NavigationAgent3D = $NavigationAgent3D

func _ready():
	agent.ignore_y = false  #~ V011
	print(NOTIFICATION_NODE_RECACHE_REQUESTED)  #~ V011
