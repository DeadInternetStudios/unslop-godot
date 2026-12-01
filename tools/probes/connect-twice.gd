# Connecting one signal to one method twice (rule R004).
#
# Connects the same callable twice, with and without flags, from two places (as an editor
# connection and a connect() call would), with a lambda, and inside a function that runs every
# frame. Prints what the engine says and how many times the handler runs.
#
#   node tools/run-probe.mjs tools/probes/connect-twice.gd --godot 4.2
extends SceneTree

class Receiver extends Node:
	var hits := 0
	func on_pressed() -> void:
		hits += 1

func _initialize() -> void:
	create_timer(20.0).timeout.connect(quit)
	await process_frame
	var r := Receiver.new()
	root.add_child(r)

	var b := Button.new()
	root.add_child(b)
	var e1 := b.pressed.connect(r.on_pressed)
	var e2 := b.pressed.connect(r.on_pressed)
	print("first connect returned ", error_string(e1), ", second returned ", error_string(e2))
	b.pressed.emit()
	print("handler ran ", r.hits, " time(s) after one emit")

	r.hits = 0
	var b2 := Button.new()
	root.add_child(b2)
	b2.pressed.connect(r.on_pressed)
	b2.pressed.connect(r.on_pressed, CONNECT_REFERENCE_COUNTED)
	b2.pressed.emit()
	print("with CONNECT_REFERENCE_COUNTED on the second: handler ran ", r.hits, " time(s)")

	r.hits = 0
	var b3 := Button.new()
	root.add_child(b3)
	b3.pressed.connect(func(): r.hits += 1)
	b3.pressed.connect(func(): r.hits += 1)
	b3.pressed.emit()
	print("two lambdas: handler ran ", r.hits, " time(s)")

	r.hits = 0
	var b4 := Button.new()
	root.add_child(b4)
	for i in 3:
		if not b4.pressed.is_connected(r.on_pressed):
			b4.pressed.connect(r.on_pressed)
	b4.pressed.emit()
	print("is_connected guard in a loop of 3: handler ran ", r.hits, " time(s)")

	r.hits = 0
	var b5 := Button.new()
	root.add_child(b5)
	b5.pressed.connect(r.on_pressed, CONNECT_ONE_SHOT)
	b5.pressed.emit()
	b5.pressed.emit()
	print("CONNECT_ONE_SHOT, two emits: handler ran ", r.hits, " time(s)")
	print("done")
	quit()
