extends Node

var sounds := {
	"jump": preload("res://audio/jump.wav"),
	"land": preload("res://audio/land.wav"),
}

@onready var sfx: AudioStreamPlayer = $Sfx


func play(name: String) -> void:
	sfx.stream = sounds[name] #~ G016
	sfx.play()
