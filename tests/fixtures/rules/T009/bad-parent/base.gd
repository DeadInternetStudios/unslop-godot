class_name Creature
extends Node2D

var health = 10
const LIMIT = 5
signal died
enum Mood { CALM, ANGRY }

func hurt(amount: int) -> void:
	health -= amount
