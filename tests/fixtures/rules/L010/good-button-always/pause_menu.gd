extends CanvasLayer

func _on_resume_pressed() -> void:
	get_tree().paused = false

func pause() -> void:
	get_tree().paused = true
