extends Node
class_name Timer
## Counts the seconds of the current run.

var seconds := 0.0
var running := false


func start() -> void:
	seconds = 0.0
	running = true


func _process(delta: float) -> void:
	if running:
		seconds += delta
