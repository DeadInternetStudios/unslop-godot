#! godot 4.3
extends Node2D

# A node path is not a type. $Sprite is a child called "Sprite", not the Godot 3 class.
@onready var sprite = $Sprite
@onready var body = $KinematicBody2D
@onready var tween_node = get_node("Tween")
@onready var pivot = $"Spatial/Pivot"
@onready var area = %Area

func _ready():
	print(sprite, body, tween_node, pivot, area)
	# Words in strings and comments are not code: Spatial, Quat, Transform, KinematicBody2D.
	print("Spatial Quat Transform")
