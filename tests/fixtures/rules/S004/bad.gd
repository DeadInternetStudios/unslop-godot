#! godot 4.3
extends Node

var health = 100
var last_health = 100
var loaded = false

func take_damage(amount):
	health -= amount

func _process(delta):
	if health != last_health:  #~ S004
		print("changed")
		last_health = health

func wait_until_loaded():
	while not loaded:  #~ S004
		await get_tree().process_frame

func finish():
	loaded = true
