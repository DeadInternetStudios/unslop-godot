extends Node

@export var jump_sound: AudioStream
@export var coin_sound: AudioStream
@export var hurt_sound: AudioStream

@onready var sfx: AudioStreamPlayer = $SFX


func play_sound(kind: String) -> void:
	match kind:
		"jump":
			sfx.stream = jump_sound #~ G016
		"coin":
			sfx.stream = coin_sound
		"hurt":
			sfx.stream = hurt_sound
	sfx.play()
