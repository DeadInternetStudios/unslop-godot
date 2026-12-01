#! godot 4.3
extends Node2D

var enemy_scene = preload("res://enemy.tscn")

func _ready():
	randomize()
	var speed = rand_range(1.0, 5.0)  #~ V003
	var snapped_pos = stepify(position.x, 16)  #~ V003
	var angle = deg2rad(90)  #~ V003
	var enemy = enemy_scene.instance()  #~ V003
	add_child(enemy)
	get_tree().change_scene("res://menu.tscn")  #~ V003
	var ms = OS.get_ticks_msec()  #~ V003
	var sprite = $Sprite
	sprite.material.set_shader_param("tint", Color.WHITE)  #~ V003
	var timer = get_tree().create_timer(1.0)
	var d = dir_contents("res://")
	var t = OS.get_unix_time()  #~ V003
	var f = funcref(self, "_ready")  #~ V003
	print(speed, snapped_pos, angle, ms, d, t, f)

func dir_contents(path):
	return path
