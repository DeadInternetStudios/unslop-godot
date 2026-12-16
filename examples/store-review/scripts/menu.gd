extends CanvasLayer

const SETTINGS = "user://settings.cfg"


func _ready() -> void:
	get_tree().auto_accept_quit = false  # X012
	$Quit.pressed.connect(_on_quit_pressed)
	$Shop.pressed.connect(_on_shop_pressed)
	$Support.pressed.connect(_on_support_pressed)


func _on_quit_pressed() -> void:
	get_tree().quit()


func _on_shop_pressed() -> void:
	OS.shell_open("https://gumroad.com/l/harbour-lights")  # X014


func _on_support_pressed() -> void:
	OS.shell_open("https://example.com/harbour-lights/credits")


func save_settings() -> void:
	var settings := ConfigFile.new()
	settings.set_value("video", "fullscreen", false)
	settings.save("/Users/shared/Settings.cfg")  # X013
