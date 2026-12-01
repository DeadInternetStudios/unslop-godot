#! godot 4.3
extends Node2D

func _ready():
	print("awake")

func Start():  #~ A004
	print("start")

func _process(delta):
	pass

func _physics_process(delta):
	pass

func OnTriggerEnter2D(other):  #~ A004
	pass

func _exit_tree():
	pass
