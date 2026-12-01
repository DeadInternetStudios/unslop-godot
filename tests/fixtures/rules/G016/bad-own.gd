extends AudioStreamPlayer

# This script sits on the one player that every sound goes through.


func play_sound(sound: AudioStream) -> void:
	stream = sound #~ G016
	play()
