extends CanvasLayer

@onready var resume_button: Button = $Panel/Buttons/ResumeButton
@onready var quit_button: Button = $Panel/Buttons/QuitButton


func show():
	visible = true
	resume_button.grab_focus()


func _on_resume_button_pressed() -> void:
	get_tree().paused = false
	visible = false


func _on_quit_button_pressed() -> void:
	get_tree().quit()
