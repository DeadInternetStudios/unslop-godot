extends Node

var gold := 0

func _ready() -> void:
	if OS.is_debug_build():
		print("debug build, gold starts at ", gold)
	if OS.has_feature("editor"):
		print("running from the editor")
