#! godot 4.3
extends Node2D

var enemy_scene = preload("res://enemy.tscn")

func _ready():
	randomize()
	var speed = randf_range(1.0, 5.0)
	var snapped_pos = snapped(position.x, 16)
	var angle = deg_to_rad(90)
	var enemy = enemy_scene.instance()  #~ V003
	add_child(enemy)
	get_tree().change_scene_to_file("res://menu.tscn")
	var ms = Time.get_ticks_msec()
	var sprite = $Sprite
	sprite.material.set_shader_param("tint", Color.WHITE)  #~ V003
	var timer = get_tree().create_timer(1.0)
	var d = dir_contents("res://")
	var t = Time.get_unix_time_from_system()
	var f = Callable(self, "_ready")
	print(speed, snapped_pos, angle, ms, d, t, f)

func dir_contents(path):
	return path
