extends Node

@export var sfx: AudioStreamPlayer


func play_sfx(sound: AudioStream) -> void:
	self.sfx.stream = sound #~ G016
	self.sfx.play()
