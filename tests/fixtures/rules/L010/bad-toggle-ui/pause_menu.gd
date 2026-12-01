extends CanvasLayer

func _ready() -> void:
	hide()

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("jump"):
		toggle_pause()

func toggle_pause() -> void:
	get_tree().paused = not get_tree().paused #~ L010
	visible = get_tree().paused
