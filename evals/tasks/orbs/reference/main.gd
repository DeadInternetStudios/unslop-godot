extends Node2D

const Orb = preload("res://orb.tscn")

var start_time


func _ready():
	randomize()
	start_time = Time.get_ticks_msec()
	$Spawn.timeout.connect(_on_spawn_timeout)
	$Player.collected.connect(_on_collected)


func _on_spawn_timeout():
	var orb = Orb.instantiate()
	orb.position = Vector2(randf_range(20, 300), randf_range(20, 160))
	add_child(orb)


func _on_collected(value):
	Score.add(value)
	$HUD.set_score(Score.total)
	if Score.total >= 10:
		get_tree().change_scene_to_file("res://end.tscn")
