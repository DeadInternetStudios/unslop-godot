extends Node

# The plugin is in the folder, so a class it does not declare is a typo.

var runner: GutRunner
var other: GutRunnr  #~ A001

func _ready() -> void:
	runner.run()
