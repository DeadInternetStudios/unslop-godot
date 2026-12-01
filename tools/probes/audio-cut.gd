# Sounds that cut each other off, and a sound that dies with the node that played it (rules G016, G021).
#
# Builds a one-second stream that is silent for the first half and a loud tone for the second half,
# plays it on an AudioStreamPlayer and reads the Master bus peak with the Dummy audio driver, which
# still mixes, but slower than the clock: it moves in steps of about 0.09 s and runs at roughly
# 0.6 of real time. So the probe waits on the playback position, never on a timer. Questions:
#   1. what is max_polyphony by default;
#   2. does playing again after 0.4 s of the first playback cut the first one, so that its tone
#      (0.5 s to 1.0 s) is gone while the second one is still in its silent first half;
#   3. does a player that is a child of a node that calls queue_free() right after play() stop,
#      against the same player left alone (the control).
#
#   node tools/run-probe.mjs tools/probes/audio-cut.gd --godot 4.2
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
	return AudioServer.get_bus_peak_volume_left_db(0, 0)

func loud(db: float) -> String:
	return "loud (%.0f dB)" % db if db > -40.0 else "silent"

## Wait until the player's latest playback has reached `seconds` of its stream.
func until(p: AudioStreamPlayer, seconds: float) -> void:
	var guard := 0
	while p.get_playback_position() < seconds and guard < 600:
		await process_frame
		guard += 1

## Wait a little game time for the mixer's next steps to arrive.
func settle(seconds: float) -> void:
	await create_timer(seconds).timeout

func make_player(parent: Node, stream: AudioStream) -> AudioStreamPlayer:
	var p := AudioStreamPlayer.new()
	p.stream = stream
	parent.add_child(p)
	return p

func _initialize() -> void:
	var stream := make_stream()
	var host := Node.new()
	root.add_child(host)
	await process_frame
	var p := make_player(host, stream)
	print("max_polyphony default: ", p.max_polyphony)
	await process_frame

	p.play()
	await until(p, 0.7)
	print("one play, read at 0.7 s of the stream: ", loud(peak()))
	p.stop()
	await settle(0.4)

	for polyphony in [1, 4]:
		p.max_polyphony = polyphony
		p.play()
		await until(p, 0.4)
		p.play()
		await settle(0.05)
		await until(p, 0.3)
		print("max_polyphony ", polyphony, ": second play after 0.4 s; the latest playback is at ", snapped(p.get_playback_position(), 0.01), " s, the first would be at about 0.7 s: ", loud(peak()))
		p.stop()
		await settle(0.5)

	# Control: a child player, parent left alone, started inside the tone, still loud a while later.
	var keep := Node.new()
	root.add_child(keep)
	await process_frame
	var s1 := make_player(keep, stream)
	await process_frame
	s1.play(0.5)
	await settle(0.1)
	await settle(0.3)
	print("control, parent kept: ", loud(peak()))
	keep.queue_free()
	await settle(0.5)

	# Test: same start, parent freed in the same frame as play(), as `$Sound.play(); queue_free()` does.
	var enemy := Node.new()
	root.add_child(enemy)
	await process_frame
	var s2 := make_player(enemy, stream)
	await process_frame
	s2.play(0.5)
	enemy.queue_free()
	await settle(0.1)
	await settle(0.3)
	print("parent freed in the same frame as play(): ", loud(peak()))
	await settle(0.5)

	# The fix the docs allow: wait for finished before freeing. Start near the end so it ends soon.
	var enemy2 := Node.new()
	root.add_child(enemy2)
	await process_frame
	var s3 := make_player(enemy2, stream)
	await process_frame
	s3.play(0.8)
	await settle(0.05)
	var heard := peak()
	await s3.finished
	print("await finished before freeing: the sound ran to its end, parent still there: ", is_instance_valid(enemy2), ", peak while it played: ", loud(heard))
	enemy2.queue_free()
	print("done")
	quit()
