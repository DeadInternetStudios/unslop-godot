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
	var text = $Label.text
	var title = get_node("Title").text
	var parent_hp = get_parent().health
	var pos = get_tree().get_first_node_in_group("player").global_position
	var shared = other.score
	var scene_score = get_tree().current_scene.score
	var owner_score = owner.score
	var made = Node.new().foo
	var hit = $Enemy.take_damage(5)
	var label_text = label.text
	var px = $Player.position.x
	print(text, title, parent_hp, pos, shared, scene_score, owner_score, made, hit, label_text, px)
