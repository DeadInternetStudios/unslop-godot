#! godot 4.3
extends Node2D

var label = $Label  #~ T003
var sprite: Sprite2D = $Sprite2D  #~ T003
var hud := %Hud  #~ T003
var timer = get_node("Timer")  #~ T003
var maybe = get_node_or_null("Maybe")  #~ T003
var boss = get_parent()  #~ T003
var main_scene = get_tree().current_scene  #~ T003
var parts = [$A, $B]  #~ T003
@export var target: Node2D = $Target  #~ T003
@warning_ignore("unsafe_property_access")
var ignored = $Ignored  #~ T003

func _ready():
	label.text = "hello"
	sprite.visible = true
