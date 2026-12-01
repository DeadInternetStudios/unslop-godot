extends CharacterBody2D

var inventory := ["sword", "shield"]
var tint := Color.WHITE
var checkpoint := Vector2.ZERO


func save_game() -> void:
	var data := {
		"position": position,
		"health": 3,
		"inventory": inventory,
	}
	var file := FileAccess.open("user://save.json", FileAccess.WRITE)
	file.store_string(JSON.stringify(data)) #~ K009


func save_more() -> void:
	var data := {}
	data["name"] = "hero"
	data["tint"] = tint
	data["spawn"] = Vector2(10, 20)
	print(JSON.stringify(data, "\t")) #~ K009


func save_nested() -> void:
	var text := JSON.stringify({"player": {"checkpoint": checkpoint}, "turns": 4}) #~ K009
	print(text)


func save_one() -> void:
	print(JSON.stringify(global_position)) #~ K009


func save_list() -> void:
	var points := [position, global_position]
	print(JSON.stringify(points)) #~ K009
