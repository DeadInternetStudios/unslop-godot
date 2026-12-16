extends CanvasLayer

const SETTINGS = "user://settings.cfg"


func _ready() -> void:
	$Quit.pressed.connect(_on_quit_pressed)
	$Shop.pressed.connect(_on_shop_pressed)
	$Support.pressed.connect(_on_support_pressed)


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST:
		_on_quit_pressed()


func _on_quit_pressed() -> void:
	get_tree().quit()


func _on_shop_pressed() -> void:
	$Shop.text = "Skins unlock as you play"


func _on_support_pressed() -> void:
	OS.shell_open("https://example.com/harbour-lights/credits")


func save_settings() -> void:
	var settings := ConfigFile.new()
	settings.set_value("video", "fullscreen", false)
	settings.save(SETTINGS)
