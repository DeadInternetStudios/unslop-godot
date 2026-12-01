extends Node

func _ready():
	var items = []
	for i in 5:
		items.append(Item.new())
	print(items.size())
