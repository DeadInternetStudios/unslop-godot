#! godot 4.7
#! engine: until 4.7
extends Node

func inspect(image: Image, rig: Skeleton3D) -> void:
	print(DisplayServer.get_display_safe_area(0))  #~ A002
	print(DisplayServer.get_display_cutouts(0))  #~ A002
	image.generate_mipmaps(false, true)  #~ A002
	image.generate_mipmaps(false, true, 0.5)  #~ A002
	rig.reset_bone_pose(0, true)  #~ A002
