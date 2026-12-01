# Does a positional player die with the node that holds it, as the plain player does? (rule G021)
#
# The same question as the last part of audio-cut.gd, for AudioStreamPlayer2D and AudioStreamPlayer3D:
# a player that is a child of a node that calls queue_free() in the same frame as play(), against
# the same player left alone (the control). Reads the Master bus peak with the Dummy audio driver,
# which mixes in steps of about 0.09 s and slower than the clock, so it waits on the playback
# position and never on a timer.
#
# Measured on 4.2.2 and 4.7.2: the 2D player is loud in the control and silent when its parent is
# freed. The 3D control is silent too (the Dummy driver does not give it to the Master bus even
# with an AudioListener3D that is current), so 3D has no answer from this probe.
#
#   node tools/run-probe.mjs tools/probes/audio-cut-spatial.gd --godot 4.2
extends SceneTree

const RATE := 22050

func make_stream() -> AudioStreamWAV:
	var n := RATE
	var data := PackedByteArray()
	data.resize(n * 2)
	for i in n:
		var v := 0
		if i >= n / 2:
			v = int(sin(float(i) * TAU * 440.0 / RATE) * 20000.0)
		data.encode_s16(i * 2, v)
	var s := AudioStreamWAV.new()
	s.format = AudioStreamWAV.FORMAT_16_BITS
	s.mix_rate = RATE
	s.stereo = false
	s.data = data
	return s

func peak() -> float:
	return maxf(AudioServer.get_bus_peak_volume_left_db(0, 0), AudioServer.get_bus_peak_volume_right_db(0, 0))

func loud(db: float) -> String:
	return "loud (%.0f dB)" % db if db > -40.0 else "silent"

func settle(seconds: float) -> void:
	await create_timer(seconds).timeout

func make_player(kind: String, parent: Node, stream: AudioStream) -> Node:
	var p: Node
	if kind == "2D":
		p = AudioStreamPlayer2D.new()
	else:
		p = AudioStreamPlayer3D.new()
	p.stream = stream
	parent.add_child(p)
	return p

func _initialize() -> void:
	var stream := make_stream()
	# A 3D player is only heard by a listener: without a camera or an AudioListener3D the control is silent too.
	root.audio_listener_enable_3d = true
	var listener := AudioListener3D.new()
	root.add_child(listener)
	listener.make_current()
	for kind in ["2D", "3D"]:
		var keep := Node.new()
		root.add_child(keep)
		await process_frame
		var a := make_player(kind, keep, stream)
		await process_frame
		a.play(0.5)
		await settle(0.1)
		await settle(0.3)
		print(kind, " control, parent kept: ", loud(peak()))
		keep.queue_free()
		await settle(0.6)

		var gone := Node.new()
		root.add_child(gone)
		await process_frame
		var b := make_player(kind, gone, stream)
		await process_frame
		b.play(0.5)
		gone.queue_free()
		await settle(0.1)
		await settle(0.3)
		print(kind, " parent freed in the same frame as play(): ", loud(peak()))
		await settle(0.6)
	print("done")
	quit()
