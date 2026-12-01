# Does changing `stream` on a player that is playing cut the playback, whatever max_polyphony says? (rule G016)
#
# audio-cut.gd showed that a second play() of the same stream cuts the first at max_polyphony 1 and
# overlaps it at 4. A script that plays different sounds on one player sets `stream` before each
# play(), so this asks the same question for that: the player has max_polyphony 4, plays stream A,
# 0.4 s into it gets stream B assigned and play() called, and the Master bus peak is read when A's
# tone (0.5 s to 1.0 s) would be sounding and B is still in its silent first half. Loud means A went
# on; silent means it was cut. The control is the same player and the same moves with the same
# stream assigned again (no change), and a second player for B (the pool the fix would use).
#
# The same is done for AudioStreamPlayer2D (the 3D player is silent on the Dummy driver, so it cannot
# be asked this way). The Dummy audio driver mixes in steps of about 0.09 s and slower than the clock,
# so the probe waits on the playback position and never on a timer.
#
#   node tools/run-probe.mjs tools/probes/audio-stream-swap.gd --godot 4.2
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

func until(p: Node, seconds: float) -> void:
	var guard := 0
	while p.get_playback_position() < seconds and guard < 600:
		await process_frame
		guard += 1

func settle(seconds: float) -> void:
	await create_timer(seconds).timeout

var kind := "AudioStreamPlayer"

func make_player(parent: Node, stream: AudioStream, polyphony: int) -> Node:
	var p: Node = ClassDB.instantiate(kind)
	p.stream = stream
	p.max_polyphony = polyphony
	parent.add_child(p)
	return p

func trial(label: String, polyphony: int, swap: bool, second_player: bool) -> void:
	label = kind + ": " + label
	var a := make_stream()
	var b := make_stream()
	var host := Node.new()
	root.add_child(host)
	await process_frame
	var p := make_player(host, a, polyphony)
	var q := make_player(host, b, polyphony) if second_player else p
	await process_frame
	p.play()
	await until(p, 0.4)
	if not second_player and swap:
		p.stream = b
	q.play()
	await settle(0.05)
	await until(q, 0.3)
	print("  ", label, ": ", loud(peak()))
	p.stop()
	q.stop()
	await settle(0.5)
	host.queue_free()
	await process_frame

func _initialize() -> void:
	create_timer(90.0).timeout.connect(quit)
	await process_frame
	for k in ["AudioStreamPlayer", "AudioStreamPlayer2D"]:
		kind = k
		print("max_polyphony 4, A playing, 0.4 s in B is played; A's tone would be sounding now")
		await trial("same player, stream not changed (play again)", 4, false, false)
		await trial("same player, stream = B, then play()", 4, true, false)
		await trial("a second player for B", 4, false, true)
		print("max_polyphony 1")
		await trial("same player, stream = B, then play()", 1, true, false)
		await trial("a second player for B", 1, false, true)
	print("done")
	quit()
