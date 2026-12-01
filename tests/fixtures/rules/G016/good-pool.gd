extends Node

@export var players: Array[AudioStreamPlayer] = []


func _free_player() -> AudioStreamPlayer:
	for p in players:
		if not p.playing:
			return p
	return players[0]


func play_sfx(sound: AudioStream) -> void:
	var p := _free_player()
	p.stream = sound
	p.play()
