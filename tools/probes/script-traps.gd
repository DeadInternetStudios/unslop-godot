# Four small traps whose engine messages the rules quote (R008, R013, R015, T014).
#
# Compiles short scripts from source text and runs them, so that parse errors and runtime errors
# show up in the output together with what the script printed.
#   R008  Tween.new()
#   R013  preload() with a path that is not a constant
#   R015  the scene tree used in _init()
#   T014  an assert() that does real work, in this (debug) build
#
#   node tools/run-probe.mjs tools/probes/script-traps.gd --godot 4.2
extends SceneTree

func compile(label: String, source: String) -> GDScript:
	var s := GDScript.new()
	s.source_code = source
	print("[", label, "]")
	var err := s.reload()
	if err != OK:
		print("  reload failed: ", error_string(err))
		return null
	return s

func _initialize() -> void:
	create_timer(20.0).timeout.connect(quit)
	await process_frame

	var s = compile("Tween.new()", "extends Node\nfunc go():\n\tvar tw = Tween.new()\n\tprint('  got a tween: ', tw)\n\treturn tw\n")
	if s:
		var n = s.new()
		root.add_child(n)
		n.go()
		n.queue_free()

	s = compile("create_tween() every frame is allowed", "extends Node\nfunc go():\n\tvar tw = create_tween()\n\tprint('  got a tween: ', tw != null)\n")
	if s:
		var n = s.new()
		root.add_child(n)
		n.go()
		n.queue_free()

	compile("preload with a variable", "extends Node\nvar path = 'res://probe.gd'\nfunc go():\n\treturn preload(path)\n")
	compile("preload with a const path", "extends Node\nconst PATH = 'res://probe.gd'\nfunc go():\n\treturn preload(PATH)\n")
	compile("preload with a concatenation", "extends Node\nfunc go():\n\treturn preload('res://' + 'probe.gd')\n")

	s = compile("get_node in _init", "extends Node\nfunc _init():\n\tvar x = get_node('Child')\n\tprint('  get_node in _init gave ', x)\n")
	if s:
		var n = s.new()
		n.free()
	s = compile("$Child in _init", "extends Node\nfunc _init():\n\tvar x = $Child\n\tprint('  $Child in _init gave ', x)\n")
	if s:
		var n = s.new()
		n.free()
	s = compile("get_tree in _init", "extends Node\nfunc _init():\n\tvar t = get_tree()\n\tprint('  get_tree() in _init gave ', t)\n")
	if s:
		var n = s.new()
		n.free()
	s = compile("get_parent in _init", "extends Node\nfunc _init():\n\tvar p = get_parent()\n\tprint('  get_parent() in _init gave ', p)\n")
	if s:
		var n = s.new()
		n.free()
	s = compile("add_child in _init", "extends Node\nfunc _init():\n\tadd_child(Node.new())\n\tprint('  add_child in _init: children ', get_child_count())\n")
	if s:
		var n = s.new()
		n.free()

	s = compile("assert with work in it", "extends RefCounted\nvar count = 0\nfunc bump():\n\tcount += 1\n\treturn true\nfunc go():\n\tassert(bump(), 'bump failed')\n\tprint('  bump ran ', count, ' time(s); debug build: ', OS.is_debug_build(), ', template: ', OS.has_feature('template'), ', editor: ', OS.has_feature('editor'))\n")
	if s:
		s.new().go()

	print("done")
	quit()
