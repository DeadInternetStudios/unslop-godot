extends Node2D

const HERO := preload("res://assets/Hero.png") #~ R012
const ENEMY := preload("res://sprites/enemy.png") #~ R012
const WORLD := "res://scenes/level.tscn"


func _ready() -> void:
	var level := load("res://scenes/Level.tscn") #~ R012
	var other := load("res://levels/level.tscn") #~ R012
	var ok := load("res://assets/hero.png")
	print(level, other, ok, HERO, ENEMY, WORLD)


func _on_next() -> void:
	get_tree().change_scene_to_file("res://scenes/level2.tscn") #~ R012
	get_tree().change_scene_to_file(WORLD)
