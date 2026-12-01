# Changing an array or dictionary while a `for` loop walks it (rule R011).
#
# Erases and removes inside `for x in array`, appends inside it, erases keys inside
# `for k in dict`, and shows the three safe forms: iterate a copy, iterate backwards, and
# collect first.
#
#   node tools/run-probe.mjs tools/probes/iteration.gd --godot 4.2
extends SceneTree

func by_index() -> void:
	var c := [1, 2, 3, 4, 5, 6]
	var seen := []
	for i in c.size():
		seen.append(c[i])
		if c[i] % 2 == 0:
			c.remove_at(i)
	print("remove_at by index while iterating range(size): saw ", seen)

func _initialize() -> void:
	create_timer(20.0).timeout.connect(quit) # a runtime error ends the function it is in, not the process
	var a := [1, 2, 3, 4, 5, 6]
	var seen := []
	for x in a:
		seen.append(x)
		if x % 2 == 0:
			a.erase(x)
	print("erase evens while iterating [1..6]: saw ", seen, ", left ", a)

	var b := [1, 2, 3, 4, 5, 6]
	seen = []
	for x in b:
		seen.append(x)
		b.erase(x)
	print("erase every element while iterating [1..6]: saw ", seen, ", left ", b)

	by_index()

	var d := [1, 2, 3]
	seen = []
	var guard := 0
	for x in d:
		seen.append(x)
		guard += 1
		if guard < 10 and x == 1:
			d.append(9)
	print("append while iterating [1, 2, 3]: saw ", seen)

	var e := [1, 2, 3, 4, 5, 6]
	for x in e.duplicate():
		if x % 2 == 0:
			e.erase(x)
	print("iterate a copy: left ", e)

	var f := [1, 2, 3, 4, 5, 6]
	for i in range(f.size() - 1, -1, -1):
		if f[i] % 2 == 0:
			f.remove_at(i)
	print("iterate backwards: left ", f)

	var dict := {"a": 1, "b": 2, "c": 3}
	seen = []
	for k in dict:
		seen.append(k)
		if k == "a":
			dict.erase("b")
	print("erase another key while iterating a dictionary: saw ", seen, ", left ", dict)

	var dict2 := {"a": 1, "b": 2, "c": 3}
	seen = []
	for k in dict2:
		seen.append(k)
		dict2.erase(k)
	print("erase each key while iterating a dictionary: saw ", seen, ", left ", dict2)

	var dict3 := {"a": 1, "b": 2}
	seen = []
	var g := 0
	for k in dict3:
		seen.append(k)
		g += 1
		if g < 5:
			dict3["z%d" % g] = g
	print("add keys while iterating a dictionary: saw ", seen)
	print("done")
	quit()
