extends Node2D

@onready var ball = $Ball


func _ready() -> void:
	ball.scale = Vector2(0.5, 0.5) #~ Y002


func grow() -> void:
	$Ball.scale = Vector2(2, 2) #~ Y002
	$Ball.scale.y = 3.0
