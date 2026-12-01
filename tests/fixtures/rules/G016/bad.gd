extends Node

# One player for every sound effect of the game.
@onready var sfx: AudioStreamPlayer = $Sfx


func play_sfx(sound: AudioStream) -> void:
	sfx.stream = sound #~ G016
	sfx.play()
