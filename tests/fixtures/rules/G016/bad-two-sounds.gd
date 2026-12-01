extends Node

const COIN := preload("res://audio/coin.wav")
const HIT := preload("res://audio/hit.wav")

@onready var sfx: AudioStreamPlayer = $Sfx


func _on_coin_picked() -> void:
	sfx.stream = COIN #~ G016
	sfx.play()


func _on_player_hit() -> void:
	sfx.stream = HIT
	sfx.play()
