extends CanvasLayer

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_WHEN_PAUSED
	hide()

func _on_resume_pressed() -> void:
	get_tree().paused = false
	hide()
