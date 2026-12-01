#! godot 4.3
extends Node

func _ready():
	print("tab")
    print("four spaces")  #~ T013
	if true:
        print("eight spaces")  #~ T013
  	print("mixed")  #~ T013
