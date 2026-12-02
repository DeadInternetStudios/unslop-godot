# What the engine says when a script makes the mistakes that people make in Godot 4 games.
#
# res://cases.txt lists one case a line, "id|res://script.gd|frames". Each script goes on a node in the
# tree the way a game would put it there, and f() is called. The engine's own messages follow a
# "--- id" line. Everything the engine prints after "done" it printed on its way out (the leaks).
# tests/fixtures/runtime-messages.mjs has the cases, tools/runtime-messages.mjs runs this.
#
# None of the cases frees an object twice, recurses without end or asserts: they can crash an engine,
# and a crashed run is not retried.
extends SceneTree


func _say(text: String) -> void:
	printerr(text)


func _run(id: String, path: String, frames: int) -> void:
	_say("--- " + id)
	var script = load(path)
	if script == null:
		return
	var holder := Node.new()
	holder.name = "Main"
	holder.set_script(script)
	root.add_child(holder)
	if holder.has_method("f"):
		holder.call("f")
	for i in frames:
		await physics_frame
	holder.free()


func _initialize() -> void:
	await process_frame
	var lines := FileAccess.get_file_as_string("res://cases.txt").split("\n", false)
	for line in lines:
		var parts := line.split("|")
		await _run(parts[0], parts[1], int(parts[2]))
	_say("done")
	quit()
