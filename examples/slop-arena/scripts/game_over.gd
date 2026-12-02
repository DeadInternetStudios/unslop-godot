extends CanvasLayer

@onready var retry_button: Button = $Panel/Buttons/RetryButton
@onready var score_label: Label = $Panel/ScoreLabel


func _ready() -> void:
	score_label.text = "You scored %d" % Game.score
    retry_button.grab_focus()


func _input(event: InputEventKey):
	if event.pressed and event.keycode == KEY_R:
		_on_retry_button_pressed()


func _on_retry_button_pressed() -> void:
	get_tree().reload_scene()
