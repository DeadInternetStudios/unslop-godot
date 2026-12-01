#! godot 4.3
extends CharacterBody2D

var velocity = Vector2.ZERO  #~ T009
var position: Vector2 = Vector2.ZERO  #~ T009
var name = "Goblin"  #~ T009
var visible = false  #~ T009
const NOTIFICATION_READY = 13  #~ T009
signal ready  #~ T009
var speed = 200.0

func _physics_process(delta):
	velocity.x = speed
	move_and_slide()
