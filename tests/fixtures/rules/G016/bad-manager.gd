extends Node

# An autoload that sends every sound effect of the game through one player.
var sfx_player: AudioStreamPlayer


func _ready() -> void:
	sfx_player = AudioStreamPlayer.new()
	add_child(sfx_player)


func play_sfx(stream: AudioStream) -> void:
	sfx_player.stream = stream #~ G016
	sfx_player.play()
