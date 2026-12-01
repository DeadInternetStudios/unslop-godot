extends CharacterBody2D

var inventory := ["sword", "shield"]
var tint := Color.WHITE


func save_game() -> void:
	var data := {
		"position": [position.x, position.y],
		"tint": tint.to_html(),
		"spawn": var_to_str(global_position),
		"health": 3,
		"rotation": rotation,
		"inventory": inventory,
		"path": get_path(),
	}
	var file := FileAccess.open("user://save.json", FileAccess.WRITE)
	file.store_string(JSON.stringify(data))


func save_binary() -> void:
	var file := FileAccess.open("user://save.dat", FileAccess.WRITE)
	file.store_var({"position": position, "tint": tint})


func save_config() -> void:
	var config := ConfigFile.new()
	config.set_value("save", "position", position)
	config.save("user://save.cfg")


func describe() -> String:
	return JSON.stringify({"name": name, "ints": PackedInt32Array([1, 2])})
