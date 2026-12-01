#! godot 4.3
extends Node

var peers = {}

func ready_state(p):
	var state := p.ws.get_ready_state()  #~ T001
	var unit := p.cross(Vector3.UP).normalized()  #~ T001
	return [state, unit]

func packet(id):
	var socket := peers[id]  #~ T001
	var pkt := socket.get_packet()  #~ T001
	return pkt

func slot(index, count: int):
	var a := index % 7  #~ T001
	var b := count % index  #~ T001
	var c := count % 7
	return [a, b, c]
