extends Node

signal item_added(id, count)

var items: Dictionary = {}


func add_item(id: String, count: int = 1) -> void:
	items[id] = items.get(id, 0) + count
	item_added.emit(id, items[id])


func count_of(id: String) -> int:
	return items.get(id, 0)
