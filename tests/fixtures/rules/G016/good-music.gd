extends Node

@onready var music_player: AudioStreamPlayer = $MusicPlayer


func play_track(track: AudioStream) -> void:
	music_player.stream = track
	music_player.play()
