extends Node

const RANGE := 2.5

var level := 0


func start() -> void:
	level = 1


func height() -> float:
	return sin(float(level)) * RANGE
