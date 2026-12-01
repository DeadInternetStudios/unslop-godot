extends Node

const RING := preload("res://audio/ring.wav")
const ANSWER := preload("res://audio/answer.wav")

@onready var phone: AudioStreamPlayer = $Phone


func _on_call() -> void:
	phone.stream = RING
	phone.play()
	await phone.finished
	phone.stream = ANSWER
	phone.play()
