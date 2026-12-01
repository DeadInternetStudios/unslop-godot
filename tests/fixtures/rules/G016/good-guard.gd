extends Node

@onready var sfx: AudioStreamPlayer = $Sfx


func play_sfx(sound: AudioStream) -> void:
	if not sfx.playing:
		sfx.stream = sound
		sfx.play()
