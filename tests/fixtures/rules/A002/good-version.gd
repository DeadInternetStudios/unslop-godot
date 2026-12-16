#! godot 4.8
extends Node

func inspect(image: Image, rig: Skeleton3D) -> void:
	print(DisplayServer.get_display_safe_area())
	print(DisplayServer.get_display_safe_area(0))
	print(DisplayServer.get_display_cutouts(0))
	image.generate_mipmaps()
	image.generate_mipmaps(false)
	image.generate_mipmaps(false, true)
	image.generate_mipmaps(false, true, 0.5)
	rig.reset_bone_pose(0)
	rig.reset_bone_pose(0, true)
