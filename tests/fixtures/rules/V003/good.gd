#! godot 4.3
extends Node2D

var enemy_scene = preload("res://enemy.tscn")

# A script may define its own function with an old name, and then it is not a mistake.
func rand_range(a, b):
	return randf_range(a, b)

func instance():
	return enemy_scene.instantiate()

func _ready():
	randomize()
	var speed = rand_range(1.0, 5.0)
	var snapped_pos = snappedf(position.x, 16)
	var angle = deg_to_rad(90)
	var enemy = instance()
	add_child(enemy)
	get_tree().change_scene_to_file("res://menu.tscn")
	var ms = Time.get_ticks_msec()
	var timer = get_tree().create_timer(1.0)
	var d = DirAccess.get_files_at("res://")
	var t = Time.get_unix_time_from_system()
	var f = Callable(self, "_ready")
	print(speed, snapped_pos, angle, ms, d, t, f, timer)
