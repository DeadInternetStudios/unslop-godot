extends Node


func play_sfx(sound: AudioStream) -> void:
	$Sfx.stream = sound #~ G016
	$Sfx.play()
