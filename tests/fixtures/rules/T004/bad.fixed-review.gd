#! godot 4.3
extends Node2D

@export var speed = 5
@export var jump_height: float = 3.0
@onready var sprite: Sprite2D = $Sprite2D
@onready var label: Label = $Label

func _ready():
	label.text = str(speed)
