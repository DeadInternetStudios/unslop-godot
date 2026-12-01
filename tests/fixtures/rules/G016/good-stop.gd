extends Node

@onready var sfx: AudioStreamPlayer = $Sfx


func play_sfx(sound: AudioStream) -> void:
	sfx.stop()
	sfx.stream = sound
	sfx.play()
