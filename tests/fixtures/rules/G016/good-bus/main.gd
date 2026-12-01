extends Node


func switch_to(sound: AudioStream) -> void:
	$Player.stream = sound
	$Player.play()
