extends Node

@export var players: Array[AudioStreamPlayer] = []
var sfx: AudioStreamPlayer


func _ready() -> void:
	sfx = players[0]


func play_sfx(sound: AudioStream) -> void:
	sfx = players.pick_random()
	sfx.stream = sound
	sfx.play()
