extends CanvasLayer

func _ready() -> void:
	hide()

func _on_resume_pressed() -> void:
	get_tree().paused = false #~ L010
	hide()
