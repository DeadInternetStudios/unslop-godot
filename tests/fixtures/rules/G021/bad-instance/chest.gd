extends Node3D


func open() -> void:
	%Creak.play() #~ G021
	owner.queue_free()
