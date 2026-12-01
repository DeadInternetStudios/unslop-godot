extends Node2D

const HERO := preload("res://assets/hero.png")
const SELF := preload("res://main.gd")


func _ready() -> void:
	var level := load("res://scenes/level.tscn")
	var maybe: Resource = null
	if ResourceLoader.exists("res://scenes/optional.tscn"):
		maybe = load("res://scenes/optional.tscn")
	if FileAccess.file_exists("res://saves/slot.json"):
		print(FileAccess.get_file_as_string("res://saves/slot.json"))
	var level_name := "level"
	var dynamic := load("res://scenes/" + level_name + ".tscn")
	var plugin := load("res://addons/tool/plugin.gd")
	var cached := load("res://.godot/imported/hero.png-abc.ctex")
	print(level, maybe, dynamic, plugin, cached, HERO, SELF)
