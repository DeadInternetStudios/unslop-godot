#! godot 4.3
extends CharacterBody2D

@onready var sprite: Sprite2D = $Sprite2D
@onready var timer: Timer = $Timer

func _ready():
	sprite.set_color(Color.RED)  #~ A001
	timer.begin(2.0)  #~ A001
	var cam: Camera2D = $Camera2D
	cam.shake(0.5)  #~ A001
	get_tree().reload_scene()  #~ A001
	var dir = Input.get_input_direction()  #~ A001
	var score = Mathf.max(1, 2)  #~ A001
	var enemy = EnemyBase.new()  #~ A001
	print(dir, score, enemy, velocity.magnitude())  #~ A001
	var rect: Rect2 = Rect2(0, 0, 4, 4)
	print(rect.get_center())
	print(position.distance_to_point(Vector2.ZERO))  #~ A001
	print(Time.get_current_time())  #~ A001
	var arr: Array = [1, 2, 3]
	arr.push(4)  #~ A001
	print(arr.length())  #~ A001
	var text: String = "hello"
	print(text.length(), text.size())  #~ A001
