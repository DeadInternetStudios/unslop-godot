extends Node

const SHOT := preload("res://audio/shot.wav")
const BOOM := preload("res://audio/boom.wav")

@onready var sfx: AudioStreamPlayer = $Sfx


func _on_rocket_fired() -> void:
	sfx.stream = SHOT #~ G016
	sfx.play()
	sfx.stream = BOOM
	sfx.play()
