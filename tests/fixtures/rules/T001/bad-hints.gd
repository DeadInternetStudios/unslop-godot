#! godot 4.3
extends Node

# `player` and `timer` are untyped, but their initializers tell Godot what class they hold.
# A method that class does not have makes the call a Variant.
# Nothing here is a typo: some script in the project has each of these names.
class Hero:
	func get_health():
		return 3

	func time_remaining():
		return 2.0

@onready var player = $Player
var timer = Timer.new()
var params = {}

func take_hit(amount):
	return amount

func _ready():
	var hp := player.get_health()  #~ T001
	var left := timer.time_remaining()  #~ T001
	var scale := params.get_scale()  #~ T001
	var size := params.size()
	var kids := player.get_child_count()
	var hit := take_hit(2)  #~ T001
	print(hp, left, scale, size, kids, hit)
