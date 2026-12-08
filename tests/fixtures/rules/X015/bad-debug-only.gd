extends Node

func apply_starting_bonus() -> void:
	if OS.is_debug_build():  #~ X015
		gold += 100

var gold := 0
