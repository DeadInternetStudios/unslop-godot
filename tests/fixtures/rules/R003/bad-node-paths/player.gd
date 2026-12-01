extends CharacterBody2D

@onready var sprite: Sprite2D = $Sprite #~ R003
@onready var shape: CollisionShape2D = $CollisionShape2D
@onready var score: Label = $HUD/Score
@onready var lives: Label = $HUD/Lives #~ R003
@onready var ghost: Node = get_node("Ghost/Body") #~ R003
@onready var optional: Node = get_node_or_null("Ghost")
@onready var clock: Label = %TimerLabel #~ R003


func _ready() -> void:
	sprite.visible = true
	shape.disabled = false
	score.text = "0"
	lives.text = "3"
	print(ghost, optional, clock)
