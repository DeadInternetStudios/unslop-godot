extends Node

var score = 0

static func bonus() -> int:
	return 10

func add(points: int) -> void:
	score += points
