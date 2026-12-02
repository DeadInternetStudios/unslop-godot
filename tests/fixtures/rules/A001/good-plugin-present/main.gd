extends Node

# The plugin is in the folder and declares GutRunner.

var runner: GutRunner

func _ready() -> void:
	runner.run()
