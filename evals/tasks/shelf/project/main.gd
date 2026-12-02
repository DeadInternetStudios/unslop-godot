extends Control

const InventoryScene = preload("res://UI/inventory.tscn")

@onready var title = $Title
@onready var add_button = $AddPotion


func _ready():
	var shelf = InventoryScene.instantiate()
	add_child(shelf)
	add_button.pressed.connect(_on_add_pressed)
	Inventory.item_added.connect(_on_item_added)


func _on_add_pressed():
	Inventory.add_item("potion")


func _on_item_added(id, count):
	title.text = "%s x%d" % [id, count]
