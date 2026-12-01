extends Node

const COIN := preload("res://audio/coin.wav")

@onready var sfx: AudioStreamPlayer = $Sfx


func _on_coin_picked() -> void:
	sfx.stream = COIN
	sfx.play()


func _on_second_coin() -> void:
	sfx.stream = COIN
	sfx.play()
