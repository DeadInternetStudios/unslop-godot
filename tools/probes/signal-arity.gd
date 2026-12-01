# What happens when a signal handler takes a different number of arguments than the signal sends (rule R016).
#
# Connects signals to functions with too few, too many and optional parameters, with `bind` and with
# a lambda, emits them and prints what ran and what the engine said.
#
#   node tools/run-probe.mjs tools/probes/signal-arity.gd --godot 4.2
extends SceneTree

class Emitter extends Node:
	signal one_arg(x)
	signal two_args(x, y)
	signal none()

class Receiver extends Node:
	func no_params(): print("  no_params ran")
	func one_param(a): print("  one_param ran with ", a)
	func two_params(a, b): print("  two_params ran with ", a, ", ", b)
	func optional(a, b = 5): print("  optional ran with ", a, ", ", b)

func _initialize() -> void:
	var e := Emitter.new()
	var r := Receiver.new()
	root.add_child(e)
	root.add_child(r)

	print("one_arg -> no_params")
	e.one_arg.connect(r.no_params)
	e.one_arg.emit(1)

	print("one_arg -> two_params")
	e.one_arg.connect(r.two_params)
	e.one_arg.emit(1)

	print("two_args -> one_param")
	e.two_args.connect(r.one_param)
	e.two_args.emit(1, 2)

	print("none -> one_param")
	e.none.connect(r.one_param)
	e.none.emit()

	print("one_arg -> optional")
	e.one_arg.connect(r.optional)
	e.one_arg.emit(7)

	print("one_arg -> two_params.bind(9)")
	var e2 := Emitter.new()
	root.add_child(e2)
	e2.one_arg.connect(r.two_params.bind(9))
	e2.one_arg.emit(3)

	print("one_arg -> lambda with no params")
	var e3 := Emitter.new()
	root.add_child(e3)
	e3.one_arg.connect(func(): print("  lambda ran"))
	e3.one_arg.emit(1)

	print("LineEdit.text_changed -> no_params")
	var le := LineEdit.new()
	root.add_child(le)
	le.text_changed.connect(r.no_params)
	le.text = "abc"
	le.text_changed.emit("abc")

	print("Button.pressed -> one_param")
	var b := Button.new()
	root.add_child(b)
	b.pressed.connect(r.one_param)
	b.pressed.emit()

	print("Area2D.body_entered -> no_params")
	var a := Area2D.new()
	root.add_child(a)
	a.body_entered.connect(r.no_params)
	a.body_entered.emit(Node2D.new())

	print("done")
	quit()
