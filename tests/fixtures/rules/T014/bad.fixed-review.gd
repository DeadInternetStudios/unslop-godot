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
	var result = remove_item(sword)
	assert(result, "item missing")
	var result2 = take_damage(3)
	assert(result2)
	var result3 = queue.pop_front()
	assert(result3 == null)
	var result4 = scores.erase("alice")
	assert(result4)
	var err = connect("finished", _on_finished)
	assert(err == OK)
	var err2 = config.load("user://save.cfg")
	assert(err2 == OK)
	var err3 = get_tree().change_scene_to_file("res://main.tscn")
	assert(err3 == OK)
	if sword:
		var result5 = remove_item(sword)
		assert(result5)
	var ok = sword != "" and take_damage(1) and sword.length() > 0
	assert(ok)


func _on_finished() -> void:
	pass
