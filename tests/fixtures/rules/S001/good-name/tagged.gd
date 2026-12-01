class_name Tagged
extends Node

var tags = []

func describe() -> String:
	return "%s %s" % [name, tags]
