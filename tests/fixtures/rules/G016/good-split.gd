extends Node

const COIN := preload("res://audio/coin.wav")
const HIT := preload("res://audio/hit.wav")

@onready var sfx: AudioStreamPlayer = $Sfx


func _ready() -> void:
	sfx.stream = COIN


func _on_coin_picked() -> void:
	sfx.play()
