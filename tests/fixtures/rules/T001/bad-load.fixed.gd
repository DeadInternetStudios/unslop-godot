#! godot 4.3
extends Node

# load() promises a Resource, so what the scene or script itself has is out of sight.
func _ready():
	var scene := load("res://main.tscn")
	var level = scene.instantiate()
	var other = load("res://main.tscn").instantiate()
	var Enemy = load("res://enemy.gd")
	var boss = Enemy.new()
	var kept = load("res://main.tscn")
	var made = kept.instantiate()
	print(level, other, boss, made)
