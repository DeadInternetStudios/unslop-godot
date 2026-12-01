extends Node


func switch_to(sound: AudioStream) -> void:
	$Sfx.stream = sound
	$Sfx.play()
