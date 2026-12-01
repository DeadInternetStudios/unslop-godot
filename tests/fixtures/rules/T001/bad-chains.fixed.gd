#! godot 4.3
extends Node

var peers = {}

func ready_state(p):
	var state = p.ws.get_ready_state()
	var unit = p.cross(Vector3.UP).normalized()
	return [state, unit]

func packet(id):
	var socket = peers[id]
	var pkt = socket.get_packet()
	return pkt

func slot(index, count: int):
	var a = index % 7
	var b = count % index
	var c := count % 7
	return [a, b, c]
