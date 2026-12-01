extends SceneTree
## godot --headless --script res://build_data.gd

func _init() -> void:
	var file := FileAccess.open("res://data/economy.json", FileAccess.WRITE)
	file.store_string("{}")
	quit()
