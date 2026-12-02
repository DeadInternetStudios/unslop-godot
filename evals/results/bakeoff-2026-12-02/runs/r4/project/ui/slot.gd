extends Button

var item_id := ""


func set_item(id: String, count: int) -> void:
	item_id = id
	text = "%s\n%d" % [id, count]
