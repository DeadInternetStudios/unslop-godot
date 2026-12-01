extends CharacterBody2D

@onready var sprite: Sprite2D = $Sprite2D
@onready var score: Label = %Score
@onready var deep: Label = $HUD/Score
@onready var body: Sprite2D = $Enemy/Body
@onready var quoted: Sprite2D = $"Sprite2D"
@onready var sibling: Node = get_node("../Level")
@onready var absolute: Node = get_node("/root/Main")
@onready var pet: Node2D = %Pet
@onready var first_shot: Node = $Spawner/Shot
@onready var pooled: Node = $Pool/Bullet1
@onready var optional: Node = get_node_or_null("Ghost")


func _ready() -> void:
	var label := Label.new()
	label.name = "Created"
	add_child(label)
	print(sprite, score, deep, body, quoted, sibling, absolute, optional, pet, first_shot, pooled, $Created)
