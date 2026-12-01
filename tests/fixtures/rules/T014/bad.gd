#! godot 4.3
extends Node

signal finished

var items: Array = []
var queue: Array = []
var scores: Dictionary = {}
var health := 10
var config := ConfigFile.new()


func remove_item(item) -> bool:
	if not items.has(item):
		return false
	items.erase(item)
	return true


func take_damage(amount: int) -> bool:
	health -= amount
	return health > 0


func _ready() -> void:
	var sword := "sword"
	assert(remove_item(sword), "item missing")  #~ T014
	assert(take_damage(3))  #~ T014
	assert(queue.pop_front() == null)  #~ T014
	assert(scores.erase("alice"))  #~ T014
	assert(connect("finished", _on_finished) == OK)  #~ T014
	assert(config.load("user://save.cfg") == OK)  #~ T014
	assert(get_tree().change_scene_to_file("res://main.tscn") == OK)  #~ T014
	if sword:
		assert(remove_item(sword))  #~ T014
	assert(sword != "" and take_damage(1) and sword.length() > 0)  #~ T014


func _on_finished() -> void:
	pass
