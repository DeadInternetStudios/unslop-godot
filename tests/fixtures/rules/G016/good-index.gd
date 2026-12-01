extends Node

@export var players: Array[AudioStreamPlayer] = []
var next := 0


func play_sfx(sound: AudioStream) -> void:
	players[next].stream = sound
	players[next].play()
	next = (next + 1) % players.size()
