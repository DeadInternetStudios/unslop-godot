class_name Creature
extends Node2D

var health = 10
signal died

func hurt(amount: int) -> void:
	health -= amount
