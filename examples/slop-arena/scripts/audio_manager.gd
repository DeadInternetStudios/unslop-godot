extends Node
## Plays every sound effect of the game.

var sfx_player: AudioStreamPlayer


func _ready() -> void:
	sfx_player = AudioStreamPlayer.new()
	sfx_player.volume_linear = 0.8
	add_child(sfx_player)


func play_sfx(sound: AudioStream) -> void:
	sfx_player.stream = sound
	sfx_player.play()
