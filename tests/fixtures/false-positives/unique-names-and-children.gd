#! godot 4.3
extends Node

# Direct children, paths and %Unique names are fine.
func _ready():
	var player = get_node("Player")
	var score = get_node("HUD/Score")
	var boss = %Boss
	var label = $"UI/Score Label"
	print(player, score, boss, label)
