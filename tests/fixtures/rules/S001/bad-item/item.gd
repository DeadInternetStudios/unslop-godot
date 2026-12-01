class_name Item
extends Node  #~ S001

var title = ""
var price = 10

func label() -> String:
	return "%s: %d" % [title, price]
