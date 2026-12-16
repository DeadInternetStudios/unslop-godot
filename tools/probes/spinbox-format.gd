extends SceneTree

# Run with tools/run-probe.mjs --godot 4.8. A broken format does not abort the load.
func _init() -> void:
	var box := SpinBox.new()
	box.step = 0.01
	box.value = 25.75
	for sample in ["%d%", "{value} ms", "%s / %s", "%%", "ms", "%s", "%d%%", "%05.2f%%", "EUR %+.2f", "%% %d", "%s%%", "%x", "%i", "%-5s", ""]:
		box.format = sample
		print('"', sample, '" -> ', box.get_line_edit().text)
	box.free()
	quit()
