extends Control

func _input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		get_tree().paused = not get_tree().paused


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
