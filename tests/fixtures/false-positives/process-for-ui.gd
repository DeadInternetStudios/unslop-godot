#! godot 4.3
extends Control

# _process is the right place for UI, visual effects and input polling.
@onready var label: Label = $Label
@onready var bar: ProgressBar = $ProgressBar
var score := 0
var shown := 0.0

func _process(delta):
	shown = lerp(shown, float(score), 8.0 * delta)
	label.text = "Score: %d" % int(shown)
	bar.value = shown
	modulate.a = lerp(modulate.a, 1.0, 4.0 * delta)
	if Input.is_action_pressed("ui_accept"):
		score += 1
