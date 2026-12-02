extends Panel

signal closed
signal slot_chosen(index)

const SlotScene = preload("res://ui/slot.tscn")

var slots: Array = []

@onready var grid = $Grid
@onready var title = $Title


func _ready():
	for i in range(6):
		var slot = SlotScene.instantiate()
		slot.custom_minimum_size = Vector2(64, 64)
		slot.pressed.connect(_on_slot_pressed.bind(i))
		grid.add_child(slot)
		slots.append(slot)
	Inventory.item_added.connect(_on_item_added)


func _on_close_pressed():
	closed.emit()
	hide()


func _on_slot_pressed(index):
	emit_signal("slot_chosen", index)
	slots[index].modulate = Color.YELLOW
	await get_tree().create_timer(0.2).timeout
	slots[index].modulate = Color.WHITE


func _on_item_added(id, count):
	for slot in slots:
		if slot.item_id == "" or slot.item_id == id:
			slot.set_item(id, count)
			return
