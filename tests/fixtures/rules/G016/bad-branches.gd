extends Node

const COIN := preload("res://audio/coin.wav")
const HIT := preload("res://audio/hit.wav")

@onready var sfx: AudioStreamPlayer = $Sfx


func play_sfx(kind: String) -> void:
	if kind == "coin":
		sfx.stream = COIN #~ G016
	else:
		sfx.stream = HIT
	sfx.play()
