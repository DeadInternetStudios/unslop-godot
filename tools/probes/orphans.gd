# What happens to a node that was taken out of the tree and never freed (rule L001).
#
# Counts the orphan nodes the engine reports after each way of removing a node: remove_child alone,
# remove_child then queue_free, remove_child then add_child again, a loop that clears a container
# with remove_child, and a node that was never added at all.
#
#   node tools/run-probe.mjs tools/probes/orphans.gd --godot 4.2
extends SceneTree

func orphans() -> int:
	return int(Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT))

func _initialize() -> void:
	var holder := Node.new()
	root.add_child(holder)
	await process_frame
	var base := orphans()
	print("start: ", orphans() - base)

	var a := Node.new()
	holder.add_child(a)
	print("added a: ", orphans() - base)
	holder.remove_child(a)
	print("remove_child(a): ", orphans() - base)
	a.queue_free()
	await process_frame
	print("then a.queue_free() and a frame: ", orphans() - base)

	var b := Node.new()
	holder.add_child(b)
	holder.remove_child(b)
	print("remove_child(b): ", orphans() - base)
	holder.add_child(b)
	print("then add_child(b) again: ", orphans() - base)
	holder.remove_child(b)
	b.free()
	print("remove_child(b) and b.free(): ", orphans() - base)

	var parent := Node.new()
	parent.add_child(Node.new())
	parent.add_child(Node.new())
	holder.add_child(parent)
	holder.remove_child(parent)
	print("remove_child of a node with 2 children: ", orphans() - base)
	parent.queue_free()
	await process_frame
	print("then queue_free of that node and a frame: ", orphans() - base)

	for i in 5:
		holder.add_child(Node.new())
	for child in holder.get_children():
		holder.remove_child(child)
	print("loop clearing 5 children with remove_child: ", orphans() - base)

	var kept: Array[Node] = []
	var c := Node.new()
	holder.add_child(c)
	holder.remove_child(c)
	kept.append(c)
	print("removed and kept in an array: ", orphans() - base)

	var d := Node.new()
	print("Node.new() never added: ", orphans() - base)

	var e := Node.new()
	holder.add_child(e)
	var f := Node2D.new()
	root.add_child(f)
	e.reparent(f)
	print("reparent: ", orphans() - base)

	print("done")
	quit()
