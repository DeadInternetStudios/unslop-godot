extends Node2D

const Orb = preload("res://orb.tscn")

var start_time


func _ready():
	randomize()
	start_time = OS.get_ticks_msec()
	$Spawn.connect("timeout", self, "_on_spawn_timeout")
	$Player.connect("collected", self, "_on_collected")


func _on_spawn_timeout():
	var orb = Orb.instance()
	orb.position = Vector2(rand_range(20, 300), rand_range(20, 160))
	add_child(orb)


func _on_collected(value):
	Score.add(value)
	$HUD.set_score(Score.total)
	if Score.total >= 10:
		get_tree().change_scene("res://win.tscn")
