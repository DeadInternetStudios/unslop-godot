#! godot 4.3
extends Node2D

@onready var hud = $"../../HUD"  #~ S003

func _ready():
	var world = get_parent().get_parent()  #~ S003
	var boss = get_node("../../Boss")  #~ S003
	var p = get_node("/root/Main/World/Player")  #~ S003
	var q = get_tree().root.get_node("Main/World/Enemy")  #~ S003
	var r = get_tree().current_scene.get_node("World/Camera")  #~ S003
	print(world, boss, p, q, r)
