#! godot 4.3
extends Node2D

@onready var sprite = $Sprite2D
@onready var hand = $Arm/Hand
@onready var sibling = $"../Sibling"
@export var target: Node2D

signal hit

func _ready():
	get_parent().add_child(Node.new())
	var parent = get_parent()
	var up = get_node("..")
	var main = get_tree().root.get_node("Main")
	var cam = get_tree().current_scene.get_node("Camera")
	var one = get_node("../Other")
	print(parent, up, main, cam, one, sprite, hand, sibling, target)
	hit.emit()
