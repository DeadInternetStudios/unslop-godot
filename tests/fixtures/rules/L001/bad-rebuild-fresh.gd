#! godot 4.3
extends Control

@onready var list: VBoxContainer = $List
@onready var side: VBoxContainer = $Side
var _rows := {}
var made := {}


## Every row is new, so the dictionary only remembers the latest ones. The removed rows are gone for good.
func rebuild(ids: Array) -> void:
	for child in list.get_children():
		list.remove_child(child)  #~ L001
	_rows.clear()
	for id in ids:
		var row := Label.new()
		_rows[id] = row
		list.add_child(row)


## The nodes that come back are not the removed ones: a parameter, or something made here.
func rebuild_with(page: Control) -> void:
	for child in list.get_children():
		list.remove_child(child)  #~ L001
	list.add_child(page)


## Nodes that move over from another container are not a cache of the removed ones.
func swap_in() -> void:
	for child in list.get_children():
		list.remove_child(child)  #~ L001
	for node in side.get_children():
		side.remove_child(node)
		list.add_child(node)


## A local that has the name of a member is not the member.
func rebuild_shadowed(ids: Array) -> void:
	for child in list.get_children():
		list.remove_child(child)  #~ L001
	var made := {}
	for id in ids:
		made[id] = Label.new()
	for id in ids:
		var row: Label = made.get(id)
		list.add_child(row)
