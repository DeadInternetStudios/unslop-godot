extends Node

signal changed(total)

var total := 0


func add(value: int) -> void:
	total += value
	changed.emit(total)


func reset() -> void:
	total = 0
	changed.emit(total)
