extends Node

# The project turns on the plugin "gut", but addons/gut is not in the folder.
# GutRunner and Dialogic may come from there, so the finding is advice, not an error.

var runner: GutRunner  #~ A001

func _ready() -> void:
	Dialogic.start("intro")  #~ A001
