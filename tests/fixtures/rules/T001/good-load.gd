#! godot 4.3
extends Node

# preload() keeps the exact type; load() is fine for what a Resource has.
const Main = preload("res://main.tscn")
const Enemy = preload("res://enemy.gd")

func _ready():
	var level := Main.instantiate()
	var boss := Enemy.new()
	var packed := preload("res://main.tscn").instantiate()
	var scene := load("res://main.tscn")
	var rid := scene.get_rid()
	var path := scene.resource_path
	var copy := scene.duplicate()
	print(level, boss, packed, rid, path, copy)
