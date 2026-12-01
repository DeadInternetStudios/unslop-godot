#! godot 4.3
extends Node2D

@export @onready var speed = 5  #~ T004
@onready @export var jump_height: float = 3.0  #~ T004
@export @onready var sprite: Sprite2D = $Sprite2D  #~ T004
@export
@onready var label: Label = $Label  #~ T004

func _ready():
	label.text = str(speed)
