extends Node2D

const Obstacle = preload("res://obstacle.tscn")

var score = 0


func _ready():
	Save.load_data()
	$Spawn.timeout.connect(_on_spawn_timeout)


func _on_spawn_timeout():
	var obstacle = Obstacle.instantiate()
	obstacle.position = Vector2(340, 150)
	obstacle.hit.connect(_on_hit)
	add_child(obstacle)
	score += 1
	$HUD.show_score(score)


func _on_hit():
	if score > Save.data["best"]:
		Save.data["best"] = score
		Save.save_data()
	get_tree().reload_current_scene()
