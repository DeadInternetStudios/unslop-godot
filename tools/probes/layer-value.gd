# What the layer helpers do with a layer number that is out of range, and what a decimal number
# means as a layer (rule Y001).
#
# Layer numbers are 1 to 32. This calls set_collision_layer_value and set_collision_mask_value with 0
# and 33, shows the layer afterwards, and prints what the plain number assignments `= 3` and `= 4`
# turn into when read back as layer numbers.
#
#   node tools/run-probe.mjs tools/probes/layer-value.gd --godot 4.2
extends SceneTree

func bits(n: int) -> String:
	var out := []
	for i in 32:
		if n & (1 << i):
			out.append(i + 1)
	return str(out)

func _initialize() -> void:
	create_timer(20.0).timeout.connect(quit)
	var a := Area2D.new()
	a.collision_layer = 0
	print("start: layers ", bits(a.collision_layer))
	a.set_collision_layer_value(0, true)
	print("after set_collision_layer_value(0, true): layers ", bits(a.collision_layer))
	a.set_collision_layer_value(33, true)
	print("after set_collision_layer_value(33, true): layers ", bits(a.collision_layer))
	a.set_collision_mask_value(0, true)
	print("after set_collision_mask_value(0, true): mask ", bits(a.collision_mask))
	print("get_collision_layer_value(0): ", a.get_collision_layer_value(0))
	a.collision_layer = 3
	print("collision_layer = 3 means layers ", bits(a.collision_layer))
	a.collision_layer = 4
	print("collision_layer = 4 means layers ", bits(a.collision_layer))
	a.collision_layer = 0
	a.set_collision_layer_value(3, true)
	print("set_collision_layer_value(3, true) from 0 gives the number ", a.collision_layer)
	a.free()
	quit()
