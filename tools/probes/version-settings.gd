# Run in a blank project. User keys would otherwise also satisfy has_setting().
extends SceneTree

func _initialize() -> void:
	for key in [
		"rendering/textures/streaming/enabled",
		"rendering/textures/streaming/memory_budget_mb",
		"display/window/size/enable_toggle_fullscreen_shortcut",
		"audio/buses/gui_theme_bus",
	]:
		print(key, " built in: ", ProjectSettings.has_setting(key))
	quit()
