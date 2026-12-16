extends Node

var level_name := "harbour"


func _ready() -> void:
	build_level()


func build_level() -> void:
	var scene_root = get_tree().current_scene
	if scene_root == null:
		return
	for i in range(6):
		var crate = preload("res://scenes/crate.tscn").instantiate()
		crate.position = Vector2(64.0 * i, 32.0)
		scene_root.add_child(crate)


func report_level() -> void:
	var editor := EditorInterface.get_edited_scene_root()  # W006
	if editor != null:
		print("editing ", editor.name)


func difficulty() -> int:
	if OS.is_debug_build():  # X015
		return 1
	return 3


func spawn_debug_helpers() -> void:
	if OS.is_debug_build():  # X015
		var helper = preload("res://scenes/debug_overlay.tscn").instantiate()
		add_child(helper)
