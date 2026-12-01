extends Node

const COIN := preload("res://audio/coin.wav")
const HIT := preload("res://audio/hit.wav")

@onready var coin_sfx: AudioStreamPlayer = $CoinSfx
@onready var hit_sfx: AudioStreamPlayer = $HitSfx


func _on_coin_picked() -> void:
	coin_sfx.stream = COIN
	coin_sfx.play()


func _on_player_hit() -> void:
	hit_sfx.stream = HIT
	hit_sfx.play()
