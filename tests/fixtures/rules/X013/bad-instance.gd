extends Node

func save_settings(fullscreen: bool) -> void:
	var settings := ConfigFile.new()
	settings.set_value("video", "fullscreen", fullscreen)
	settings.save("/Users/player/Library/Settings.cfg")  #~ X013
