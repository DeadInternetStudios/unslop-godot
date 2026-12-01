#! godot 4.3
extends Node2D

@onready var label = $Label
@onready var sprite: Sprite2D = $Sprite2D
@onready var hud := %Hud
@onready var timer = get_node("Timer")
@onready var maybe = get_node_or_null("Maybe")
@onready var boss = get_parent()
@onready var main_scene = get_tree().current_scene
@onready var parts = [$A, $B]
@export var target: Node2D = $Target  #~ T003
@warning_ignore("unsafe_property_access")
@onready var ignored = $Ignored

func _ready():
	label.text = "hello"
	sprite.visible = true
