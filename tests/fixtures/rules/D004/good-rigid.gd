#! godot 4.3
extends RigidBody2D

var target := Vector2.ZERO

func _ready():
	position = Vector2(10, 10)

func _physics_process(delta):
	apply_central_force((target - position) * 4.0)

func _integrate_forces(state):
	state.transform.origin = target
