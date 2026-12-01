extends Node

@onready var sfx: AudioStreamPlayer = $Sfx


func _ready() -> void:
	var poly := AudioStreamPolyphonic.new()
	poly.polyphony = 8
	sfx.stream = poly
	sfx.play()


func play_sfx(sound: AudioStream) -> void:
	var playback := sfx.get_stream_playback() as AudioStreamPlaybackPolyphonic
	playback.play_stream(sound)
