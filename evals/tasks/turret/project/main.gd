extends Node2D

const Enemy = preload("res://enemy.tscn")

@onready var ground: TileMapLayer = $Ground

var kills := {}


func _ready():
	$Spawn.timeout.connect(_on_spawn)


func _on_spawn():
	var enemy = Enemy.instantiate()
	enemy.position = Vector2(340, 100)
	enemy.connect("got_killed", _on_enemy_died)
	add_child(enemy)


func _on_enemy_died():
	var count = kills.get_or_add("zombie", 0)
	kills["zombie"] = count + 1
	$Label.text = "Kills: %d" % kills["zombie"]
