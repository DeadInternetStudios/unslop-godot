# What the engine does with a click when controls overlap (rule U001).
#
# Each case builds a Button and a transparent full-screen ColorRect in some order, pushes a left
# click at the button and prints whether the button got it. The answer decides how U001 orders
# controls: a higher CanvasLayer `layer` wins, then the later node in tree order, and the child
# index of a layer does not matter. 4.2.2 and 4.7.2 print the same table.
#
#   node tools/run-probe.mjs tools/probes/layer-order.gd --godot 4.2
extends SceneTree

var pressed_tag := ""

func click(at: Vector2) -> void:
	var ev := InputEventMouseButton.new()
	ev.button_index = MOUSE_BUTTON_LEFT
	ev.position = at
	ev.global_position = at
	ev.pressed = true
	root.push_input(ev)
	var up := InputEventMouseButton.new()
	up.button_index = MOUSE_BUTTON_LEFT
	up.position = at
	up.global_position = at
	up.pressed = false
	root.push_input(up)

func button(parent: Node, tag: String) -> Button:
	var b := Button.new()
	b.text = tag
	b.position = Vector2(10, 10)
	b.size = Vector2(100, 40)
	parent.add_child(b)
	b.pressed.connect(func(): pressed_tag = tag)
	return b

func overlay(parent: Node, filter: int = Control.MOUSE_FILTER_STOP) -> ColorRect:
	var o := ColorRect.new()
	o.color = Color(0, 0, 0, 0)
	o.position = Vector2.ZERO
	o.size = Vector2(800, 600)
	o.mouse_filter = filter
	parent.add_child(o)
	return o

func layer(parent: Node, n: int) -> CanvasLayer:
	var l := CanvasLayer.new()
	l.layer = n
	parent.add_child(l)
	return l

func case(label: String, builder: Callable) -> void:
	var holder := Node.new()
	root.add_child(holder)
	builder.call(holder)
	await process_frame
	await process_frame
	pressed_tag = ""
	click(Vector2(50, 30))
	print(label.rpad(62), " -> ", "button works" if pressed_tag != "" else "BLOCKED by the overlay")
	root.remove_child(holder)
	holder.free()
	await process_frame

func _initialize() -> void:
	await process_frame
	await case("A1 root canvas: [button, overlay]", func(h):
		button(h, "b"); overlay(h))
	await case("A2 root canvas: [overlay, button]", func(h):
		overlay(h); button(h, "b"))
	await case("B1 button in root canvas, overlay in CanvasLayer 1 (after)", func(h):
		button(h, "b"); overlay(layer(h, 1)))
	await case("B2 overlay in CanvasLayer 1 (first), button in root canvas", func(h):
		overlay(layer(h, 1)); button(h, "b"))
	await case("C1 same layer 1: [CL{overlay}, CL{button}]", func(h):
		overlay(layer(h, 1)); button(layer(h, 1), "b"))
	await case("C2 same layer 1: [CL{button}, CL{overlay}]", func(h):
		button(layer(h, 1), "b"); overlay(layer(h, 1)))
	await case("C3 [CL1{overlay}, CL2{button}]", func(h):
		overlay(layer(h, 1)); button(layer(h, 2), "b"))
	await case("C4 [CL2{overlay}, CL1{button}]", func(h):
		overlay(layer(h, 2)); button(layer(h, 1), "b"))
	await case("C5 [CL2{button}, CL1{overlay}]", func(h):
		button(layer(h, 2), "b"); overlay(layer(h, 1)))
	await case("C6 [CL1{button}, CL2{overlay}]", func(h):
		button(layer(h, 1), "b"); overlay(layer(h, 2)))
	await case("C7 button in CL -1, overlay in root canvas (after)", func(h):
		button(layer(h, -1), "b"); overlay(h))
	await case("C8 overlay in CL 1, button in CL 0 (after)", func(h):
		overlay(layer(h, 1)); button(layer(h, 0), "b"))
	await case("C9 button in the main canvas, overlay in CL 0 (after)", func(h):
		button(h, "b"); overlay(layer(h, 0)))
	await case("C10 overlay in CL 0 (first), button in the main canvas", func(h):
		overlay(layer(h, 0)); button(h, "b"))
	await case("C11 button in CL 0, overlay in the main canvas (after)", func(h):
		button(layer(h, 0), "b"); overlay(h))
	await case("C12 overlay in the main canvas (first), button in CL 0", func(h):
		overlay(h); button(layer(h, 0), "b"))
	# nested: the layer's index among its siblings differs from the tree order
	await case("D1 button's CL is index 1 in A (first sub-tree), overlay's CL index 0 in B", func(h):
		var a := Node.new(); h.add_child(a)
		a.add_child(Node.new())
		button(layer(a, 1), "b")
		var b := Node.new(); h.add_child(b)
		overlay(layer(b, 1)))
	await case("D2 overlay's CL is index 1 in A (first), button's CL index 0 in B", func(h):
		var a := Node.new(); h.add_child(a)
		a.add_child(Node.new())
		overlay(layer(a, 1))
		var b := Node.new(); h.add_child(b)
		button(layer(b, 1), "b"))
	# plain Controls nested in different branches of the root canvas
	await case("E1 root canvas, branches: [A{button}, B{overlay}]", func(h):
		var a := Control.new(); a.mouse_filter = Control.MOUSE_FILTER_IGNORE; h.add_child(a)
		button(a, "b")
		var b := Control.new(); b.mouse_filter = Control.MOUSE_FILTER_IGNORE; h.add_child(b)
		overlay(b))
	await case("E2 root canvas, branches: [A{overlay}, B{button}]", func(h):
		var a := Control.new(); a.mouse_filter = Control.MOUSE_FILTER_IGNORE; h.add_child(a)
		overlay(a)
		var b := Control.new(); b.mouse_filter = Control.MOUSE_FILTER_IGNORE; h.add_child(b)
		button(b, "b"))
	await case("F1 overlay Pass over button (root canvas, after)", func(h):
		button(h, "b"); overlay(h, Control.MOUSE_FILTER_PASS))
	await case("F2 button is a child of the overlay (Stop)", func(h):
		button(overlay(h), "b"))
	await case("F3 overlay modulate alpha 0 (Stop) after button", func(h):
		button(h, "b"); overlay(h).modulate = Color(1, 1, 1, 0))
	await case("F5 overlay self_modulate alpha 0 (Stop) after button", func(h):
		button(h, "b"); overlay(h).self_modulate = Color(1, 1, 1, 0))
	await case("F4 overlay hidden (Stop) after button", func(h):
		button(h, "b"); overlay(h).visible = false)
	print("done")
	quit()
