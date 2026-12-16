extends Node2D

var tide: Node


func _ready() -> void:
	tide = $Tide
	tide.start()


func close_window() -> void:
	get_tree().quit()
