#! godot 4.3
extends CharacterBody2D

# Methods that exist, called on receivers whose type is known.
@onready var sprite: Sprite2D = $Sprite2D
@onready var timer: Timer = $Timer

class EnemyBase:
	extends Node
	var hp := 3

func _ready():
	sprite.set_modulate(Color.RED)
	timer.start(2.0)
	var cam: Camera2D = $Camera2D
	cam.make_current()
	get_tree().reload_current_scene()
	var dir = Input.get_vector("left", "right", "up", "down")
	var score = maxi(1, 2)
	var enemy = EnemyBase.new()
	print(dir, score, enemy.hp, velocity.length())
	var rect: Rect2 = Rect2(0, 0, 4, 4)
	print(rect.get_center())
	print(position.distance_to(Vector2.ZERO))
	print(Time.get_time_string_from_system())
	var arr: Array = [1, 2, 3]
	arr.append(4)
	print(arr.size())
	var text: String = "hello"
	print(text.length())
	# Nothing is known about this node, so nothing is said about its methods.
	var thing = get_node("Thing")
	thing.whatever_method(1)
