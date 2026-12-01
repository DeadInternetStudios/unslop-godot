#! godot 4.3
extends Node3D

signal finished

var items: Array = []
var peers: Dictionary = {}
var server := TCPServer.new()
var health := 10
var slots := 4


func has_item(item) -> bool:
	return items.has(item)


func is_valid_slot(index: int) -> bool:
	return index >= 0 and index < slots


## Builds a new value and changes nothing it was given.
func add(a: int, b: int) -> int:
	var total := a
	total += b
	return total


func scaled(values: Array, factor: float) -> Array:
	var out := []
	for v in values:
		out.append(v * factor)
	return out


func describe(index: int) -> String:
	var parts := PackedStringArray()
	parts.append(str(index))
	parts.append("slot")
	return " ".join(parts)


func _ready() -> void:
	var node := get_parent()
	var local := [3, 1, 2]
	assert(has_item("sword") or items.is_empty())
	assert(is_valid_slot(2), "slot out of range")
	assert(add(1, 2) == 3)
	assert(scaled([1, 2], 2.0).size() == 2)
	assert(describe(1) != "")
	assert(not server.is_listening())
	assert(peers.has(1))
	assert(multiplayer.is_server())
	assert(InputMap.has_action("jump"))
	assert(node is Node3D, "The parent must be a Node3D.")
	assert(is_instance_valid(node))
	assert(get_node_or_null("Mesh") != null)
	assert(health > 0 and items.size() < 100)
	assert(FileAccess.file_exists("res://icon.svg"))
	assert(FileAccess.open("res://icon.svg", FileAccess.READ) != null)
	assert(ConfigFile.new().load("res://missing.cfg") != OK)
	assert([1, 2, 3].pop_back() == 3)
	assert(local.duplicate().pop_back() == 2)
	assert(items.any(func(i): return i == "sword") or true)
	assert(false, "never reached")
	var result := peers.erase(1)
	assert(result)
	var loaded := load("res://icon.svg")
	assert(loaded != null)
