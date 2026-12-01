#! godot 4.3
extends Node

@exports var speed = 10  #~ A007
@export_slider var volume = 0.5  #~ A007
@onload var label = $Label  #~ A007
@remote func sync_state():  #~ A007
	pass
@tool_script  #~ A007
var hp = 3
@export var ok = 1
@onready var fine = $Fine
