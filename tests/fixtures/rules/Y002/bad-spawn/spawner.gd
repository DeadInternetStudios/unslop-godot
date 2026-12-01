extends Node2D

const Ball := preload("res://ball.tscn")


func spawn(size: float) -> void:
	var ball := Ball.instantiate()
	ball.scale = Vector2(size, size) #~ Y002
	add_child(ball)
