extends CharacterBody2D


func size_of_body() -> Vector2:
	var box: Vector2 = $CollisionShape2D.shape.size
	return box + $CollisionShape2D.shape.size
