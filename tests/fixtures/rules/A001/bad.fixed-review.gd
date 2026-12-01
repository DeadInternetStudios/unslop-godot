#! godot 4.3
extends CharacterBody2D

@onready var sprite: Sprite2D = $Sprite2D
@onready var timer: Timer = $Timer

func _ready():
	sprite.set_color(Color.RED)  #~ A001
	timer.start(2.0)
	var cam: Camera2D = $Camera2D
	cam.shake(0.5)  #~ A001
	get_tree().reload_current_scene()
	var dir = Input.get_input_direction()  #~ A001
	var score = Mathf.max(1, 2)  #~ A001
	var enemy = EnemyBase.new()  #~ A001
	print(dir, score, enemy, velocity.length())
	var rect: Rect2 = Rect2(0, 0, 4, 4)
	print(rect.get_center())
	print(position.distance_to(Vector2.ZERO))
	print(Time.get_time_string_from_system())
	var arr: Array = [1, 2, 3]
	arr.push_back(4)
	print(arr.size())
	var text: String = "hello"
	print(text.length(), text.length())
