#! godot 4.3
extends Node2D

@export var other: Node
@onready var label = $Label

# Nothing here is a typo: some script in the project has each of these names.
class Player:
	var health = 100
	var score = 0
	var foo = 1

	func take_damage(amount):
		health -= amount

func _ready():
	var text := $Label.text  #~ T001
	var title := get_node("Title").text  #~ T001
	var parent_hp := get_parent().health  #~ T001
	var pos := get_tree().get_first_node_in_group("player").global_position  #~ T001
	var shared := other.score  #~ T001
	var scene_score := get_tree().current_scene.score  #~ T001
	var owner_score := owner.score  #~ T001
	var made := Node.new().foo  #~ T001
	var hit := $Enemy.take_damage(5)  #~ T001
	var label_text := label.text  #~ T001
	var px := $Player.position.x  #~ T001
	print(text, title, parent_hp, pos, shared, scene_score, owner_score, made, hit, label_text, px)
