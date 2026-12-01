extends Node

signal scored(points)
signal died

func score(points):
	scored.emit(points)
