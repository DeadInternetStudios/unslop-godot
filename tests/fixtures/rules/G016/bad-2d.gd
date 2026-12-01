extends Node2D

var sfx: AudioStreamPlayer2D


func _ready() -> void:
	sfx = AudioStreamPlayer2D.new()
	add_child(sfx)


func play_at(sound: AudioStream, where: Vector2) -> void:
	sfx.position = where
	sfx.stream = sound #~ G016
	sfx.play()
