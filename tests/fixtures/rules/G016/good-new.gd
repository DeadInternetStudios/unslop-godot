extends Node


func play_sfx(sound: AudioStream) -> void:
	var p := AudioStreamPlayer.new()
	p.stream = sound
	add_child(p)
	p.finished.connect(p.queue_free)
	p.play()
