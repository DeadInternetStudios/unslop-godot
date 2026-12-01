#! godot 4.3
extends Node2D

@onready var label = $Label
@onready var sprite: Sprite2D = $Sprite2D
@onready var hud := %Hud
@export var target: Node2D
@export var speed := 200.0
var count := 0
var later = func(): return $Later  # a lambda body runs when it is called
var path := NodePath("Label")
var literal = ^"Sprite2D"
const GREETING = "hello"
static var shared := 0
var no_initializer

func _ready():
	var local = $Label
	var again := get_parent()
	label.text = GREETING
