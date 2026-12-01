# Is a sound heard once or twice when the same player plays twice in one frame? (rule G016)
#
# Plays a steady tone on one AudioStreamPlayer, once and then several times in a row in the same
# frame, with max_polyphony 1 and 4, and then two different tones one after the other in the same
# frame (stream = A, play(), stream = B, play()). It reads the Master bus peak with the Dummy audio
# driver, which mixes in steps of about 0.09 s and slower than the clock, so it waits on the playback
# position and never on a timer. Copies of the same tone add up (three copies are about +9.5 dB);
# one copy does not.
#
#   node tools/run-probe.mjs tools/probes/audio-same-frame.gd --godot 4.2
extends SceneTree

const RATE := 22050

func make_stream(hz: float = 440.0) -> AudioStreamWAV:
	var n := RATE
	var data := PackedByteArray()
	data.resize(n * 2)
	for i in n:
		data.encode_s16(i * 2, int(sin(float(i) * TAU * hz / RATE) * 10000.0))
	var s := AudioStreamWAV.new()
	s.format = AudioStreamWAV.FORMAT_16_BITS
	s.mix_rate = RATE
	s.stereo = false
	s.data = data
	return s

func peak_db() -> float:
	return AudioServer.get_bus_peak_volume_left_db(0, 0)

func until(p: AudioStreamPlayer, seconds: float) -> void:
	var guard := 0
	while p.get_playback_position() < seconds and guard < 600:
		await process_frame
		guard += 1

func trial(label: String, polyphony: int, plays: int, swap: bool = false) -> void:
	var host := Node.new()
	root.add_child(host)
	var p := AudioStreamPlayer.new()
	p.stream = make_stream()
	p.max_polyphony = polyphony
	host.add_child(p)
	await process_frame
	var other := make_stream(660.0)
	for i in plays:
		if swap:
			p.stream = other if i % 2 == 1 else p.stream
		p.play()
	await until(p, 0.3)
	var best := -200.0
	for i in 8:
		best = maxf(best, peak_db())
		await process_frame
	print("  ", label, ": peak ", snappedf(best, 0.1), " dB")
	p.stop()
	await create_timer(0.4).timeout
	host.queue_free()
	await process_frame

# One AudioStreamPlayer with an AudioStreamPolyphonic stream, the advice that the rule gives for
# sounds that should overlap on one player: play_stream() of two different tones in one frame.
func polyphonic_trial() -> void:
	var host := Node.new()
	root.add_child(host)
	var p := AudioStreamPlayer.new()
	var poly := AudioStreamPolyphonic.new()
	poly.polyphony = 4
	p.stream = poly
	host.add_child(p)
	await process_frame
	p.play()
	var playback := p.get_stream_playback() as AudioStreamPlaybackPolyphonic
	var a := playback.play_stream(make_stream(440.0))
	var b := playback.play_stream(make_stream(660.0))
	await create_timer(0.3).timeout
	var best := -200.0
	for i in 8:
		best = maxf(best, peak_db())
		await process_frame
	print("  AudioStreamPolyphonic, play_stream() of two tones in one frame: peak ", snappedf(best, 0.1), " dB (ids ", a, " and ", b, ", is_stream_playing ", playback.is_stream_playing(a), " ", playback.is_stream_playing(b), ")")
	p.stop()
	host.queue_free()
	await process_frame

func _initialize() -> void:
	create_timer(90.0).timeout.connect(quit)
	await process_frame
	await trial("max_polyphony 1, play() once", 1, 1)
	await trial("max_polyphony 1, play() three times in one frame", 1, 3)
	await trial("max_polyphony 4, play() once", 4, 1)
	await trial("max_polyphony 4, play() three times in one frame", 4, 3)
	await trial("max_polyphony 4, stream A, play(), stream B, play() in one frame", 4, 2, true)
	await trial("max_polyphony 1, stream A, play(), stream B, play() in one frame", 1, 2, true)
	await polyphonic_trial()
	print("done")
	quit()
