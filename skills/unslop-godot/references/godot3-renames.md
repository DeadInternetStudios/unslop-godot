# Godot 3 names that Godot 4 renamed

The engine's own conversion table, kept where its row is certain and the Godot 4 name exists in the Godot 4.8 class reference. `unslop fix` applies the safe ones. This page is long: search it for the Godot 3 name (for example `add_color_override`) and do not read it whole. Syntax, changed calls and the names with no replacement are on [godot3-to-4.md](godot3-to-4.md).

## Classes and types

| Godot 3 | Godot 4 |
|---|---|
| `AnimatedSprite` | `AnimatedSprite2D` |
| `Area` | `Area3D` |
| `ARVRAnchor` | `XRAnchor3D` |
| `ARVRCamera` | `XRCamera3D` |
| `ARVRController` | `XRController3D` |
| `ARVRInterface` | `XRInterface` |
| `ARVRInterfaceGDNative` | `Node3D` |
| `ARVROrigin` | `XROrigin3D` |
| `ARVRPositionalTracker` | `XRPositionalTracker` |
| `ARVRServer` | `XRServer` |
| `AStar` | `AStar3D` |
| `AudioStreamOGGVorbis` | `AudioStreamOggVorbis` |
| `AudioStreamRandomPitch` | `AudioStreamRandomizer` |
| `AudioStreamSample` | `AudioStreamWAV` |
| `BakedLightmap` | `LightmapGI` |
| `BakedLightmapData` | `LightmapGIData` |
| `BitmapFont` | `FontFile` |
| `BoneAttachment` | `BoneAttachment3D` |
| `BoxShape` | `BoxShape3D` |
| `Camera` | `Camera3D` |
| `CapsuleShape` | `CapsuleShape3D` |
| `ClippedCamera` | `Camera3D` |
| `CollisionObject` | `CollisionObject3D` |
| `CollisionPolygon` | `CollisionPolygon3D` |
| `CollisionShape` | `CollisionShape3D` |
| `ConcavePolygonShape` | `ConcavePolygonShape3D` |
| `ConeTwistJoint` | `ConeTwistJoint3D` |
| `ConvexPolygonShape` | `ConvexPolygonShape3D` |
| `CPUParticles` | `CPUParticles3D` |
| `CSGBox` | `CSGBox3D` |
| `CSGCombiner` | `CSGCombiner3D` |
| `CSGCylinder` | `CSGCylinder3D` |
| `CSGMesh` | `CSGMesh3D` |
| `CSGPolygon` | `CSGPolygon3D` |
| `CSGPrimitive` | `CSGPrimitive3D` |
| `CSGShape` | `CSGShape3D` |
| `CSGSphere` | `CSGSphere3D` |
| `CSGTorus` | `CSGTorus3D` |
| `CubeMap` | `Cubemap` |
| `CubeMesh` | `BoxMesh` |
| `CylinderShape` | `CylinderShape3D` |
| `DirectionalLight` | `DirectionalLight3D` |
| `Directory` | `DirAccess` |
| `DynamicFont` | `FontFile` |
| `DynamicFontData` | `FontFile` |
| `EditorNavigationMeshGenerator` | `NavigationMeshGenerator` |
| `EditorSceneImporter` | `EditorSceneFormatImporter` |
| `EditorSceneImporterFBX` | `EditorSceneFormatImporterFBX2GLTF` |
| `EditorSceneImporterGLTF` | `EditorSceneFormatImporterGLTF` |
| `EditorSpatialGizmo` | `EditorNode3DGizmo` |
| `EditorSpatialGizmoPlugin` | `EditorNode3DGizmoPlugin` |
| `Generic6DOFJoint` | `Generic6DOFJoint3D` |
| `GeometryInstance` | `GeometryInstance3D` |
| `GIProbe` | `VoxelGI` |
| `GIProbeData` | `VoxelGIData` |
| `GradientTexture` | `GradientTexture2D` |
| `HeightMapShape` | `HeightMapShape3D` |
| `HingeJoint` | `HingeJoint3D` |
| `ImmediateGeometry` | `ImmediateMesh` |
| `ImmediateGeometry3D` | `ImmediateMesh` |
| `InterpolatedCamera` | `Camera3D` |
| `InterpolatedCamera3D` | `Camera3D` |
| `Joint` | `Joint3D` |
| `JSONParseResult` | `JSON` |
| `KinematicBody` | `CharacterBody3D` |
| `KinematicBody2D` | `CharacterBody2D` |
| `KinematicCollision` | `KinematicCollision3D` |
| `LargeTexture` | `ImageTexture` |
| `Light` | `Light3D` |
| `LineShape2D` | `WorldBoundaryShape2D` |
| `Listener` | `AudioListener3D` |
| `Listener2D` | `AudioListener2D` |
| `MeshInstance` | `MeshInstance3D` |
| `MultiMeshInstance` | `MultiMeshInstance3D` |
| `MultiplayerPeerGDNative` | `MultiplayerPeerExtension` |
| `Navigation2DServer` | `NavigationServer2D` |
| `NavigationAgent` | `NavigationAgent3D` |
| `NavigationMeshInstance` | `NavigationRegion3D` |
| `NavigationObstacle` | `NavigationObstacle3D` |
| `NavigationPolygonInstance` | `NavigationRegion2D` |
| `NavigationRegion` | `NavigationRegion3D` |
| `NavigationServer` | `NavigationServer3D` |
| `NetworkedMultiplayerCustom` | `MultiplayerPeerExtension` |
| `NetworkedMultiplayerENet` | `ENetMultiplayerPeer` |
| `NetworkedMultiplayerPeer` | `MultiplayerPeer` |
| `Occluder` | `OccluderInstance3D` |
| `OmniLight` | `OmniLight3D` |
| `OpenSimplexNoise` | `FastNoiseLite` |
| `PacketPeerGDNative` | `PacketPeerExtension` |
| `PanoramaSky` | `Sky` |
| `Particles2D` | `GPUParticles2D` |
| `ParticlesMaterial` | `ParticleProcessMaterial` |
| `Path` | `Path3D` |
| `PathFollow` | `PathFollow3D` |
| `PHashTranslation` | `OptimizedTranslation` |
| `PhysicalBone` | `PhysicalBone3D` |
| `Physics2DDirectBodyState` | `PhysicsDirectBodyState2D` |
| `Physics2DDirectSpaceState` | `PhysicsDirectSpaceState2D` |
| `Physics2DServer` | `PhysicsServer2D` |
| `Physics2DShapeQueryParameters` | `PhysicsShapeQueryParameters2D` |
| `Physics2DTestMotionResult` | `PhysicsTestMotionResult2D` |
| `PhysicsBody` | `PhysicsBody3D` |
| `PhysicsDirectBodyState` | `PhysicsDirectBodyState3D` |
| `PhysicsDirectSpaceState` | `PhysicsDirectSpaceState3D` |
| `PhysicsServer` | `PhysicsServer3D` |
| `PhysicsShapeQueryParameters` | `PhysicsShapeQueryParameters3D` |
| `PhysicsTestMotionResult` | `PhysicsTestMotionResult3D` |
| `PinJoint` | `PinJoint3D` |
| `PlaneShape` | `WorldBoundaryShape3D` |
| `PoolByteArray` | `PackedByteArray` |
| `PoolColorArray` | `PackedColorArray` |
| `PoolIntArray` | `PackedInt32Array` |
| `PoolRealArray` | `PackedFloat32Array` |
| `PoolStringArray` | `PackedStringArray` |
| `PoolVector2Array` | `PackedVector2Array` |
| `PoolVector3Array` | `PackedVector3Array` |
| `PopupDialog` | `Popup` |
| `Position2D` | `Marker2D` |
| `Position3D` | `Marker3D` |
| `ProceduralSky` | `Sky` |
| `Quat` | `Quaternion` |
| `RayCast` | `RayCast3D` |
| `RayShape` | `SeparationRayShape3D` |
| `RayShape2D` | `SeparationRayShape2D` |
| `Reference` | `RefCounted` |
| `RemoteTransform` | `RemoteTransform3D` |
| `ResourceInteractiveLoader` | `ResourceLoader` |
| `RigidBody` | `RigidBody3D` |
| `SceneTreeTween` | `Tween` |
| `Shape` | `Shape3D` |
| `ShortCut` | `Shortcut` |
| `Skeleton` | `Skeleton3D` |
| `SkeletonIK` | `SkeletonIK3D` |
| `SliderJoint` | `SliderJoint3D` |
| `SoftBody` | `SoftBody3D` |
| `Spatial` | `Node3D` |
| `SpatialGizmo` | `Node3DGizmo` |
| `SpatialMaterial` | `StandardMaterial3D` |
| `SphereShape` | `SphereShape3D` |
| `SpotLight` | `SpotLight3D` |
| `SpringArm` | `SpringArm3D` |
| `Sprite` | `Sprite2D` |
| `StaticBody` | `StaticBody3D` |
| `StreamCubemap` | `CompressedCubemap` |
| `StreamCubemapArray` | `CompressedCubemapArray` |
| `StreamPeerGDNative` | `StreamPeerExtension` |
| `StreamPeerSSL` | `StreamPeerTLS` |
| `StreamTexture` | `CompressedTexture2D` |
| `StreamTexture2D` | `CompressedTexture2D` |
| `StreamTexture2DArray` | `CompressedTexture2DArray` |
| `StreamTextureLayered` | `CompressedTextureLayered` |
| `Tabs` | `TabBar` |
| `TCP_Server` | `TCPServer` |
| `TextFile` | `Node3D` |
| `TextureArray` | `Texture2DArray` |
| `TextureProgress` | `TextureProgressBar` |
| `ToolButton` | `Button` |
| `Transform` | `Transform3D` |
| `VehicleBody` | `VehicleBody3D` |
| `VehicleWheel` | `VehicleWheel3D` |
| `VideoPlayer` | `VideoStreamPlayer` |
| `ViewportContainer` | `SubViewportContainer` |
| `VisibilityEnabler` | `VisibleOnScreenEnabler3D` |
| `VisibilityEnabler2D` | `VisibleOnScreenEnabler2D` |
| `VisibilityNotifier` | `VisibleOnScreenNotifier3D` |
| `VisibilityNotifier2D` | `VisibleOnScreenNotifier2D` |
| `VisibilityNotifier3D` | `VisibleOnScreenNotifier3D` |
| `VisualInstance` | `VisualInstance3D` |
| `VisualServer` | `RenderingServer` |
| `VisualShaderNodeBooleanUniform` | `VisualShaderNodeBooleanParameter` |
| `VisualShaderNodeColorUniform` | `VisualShaderNodeColorParameter` |
| `VisualShaderNodeCubeMap` | `VisualShaderNodeCubemap` |
| `VisualShaderNodeCubemapUniform` | `VisualShaderNodeCubemapParameter` |
| `VisualShaderNodeScalarClamp` | `VisualShaderNodeClamp` |
| `VisualShaderNodeScalarConstant` | `VisualShaderNodeFloatConstant` |
| `VisualShaderNodeScalarFunc` | `VisualShaderNodeFloatFunc` |
| `VisualShaderNodeScalarInterp` | `VisualShaderNodeMix` |
| `VisualShaderNodeScalarOp` | `VisualShaderNodeFloatOp` |
| `VisualShaderNodeScalarSmoothStep` | `VisualShaderNodeSmoothStep` |
| `VisualShaderNodeScalarSwitch` | `VisualShaderNodeSwitch` |
| `VisualShaderNodeScalarTransformMult` | `VisualShaderNodeTransformOp` |
| `VisualShaderNodeScalarUniform` | `VisualShaderNodeFloatParameter` |
| `VisualShaderNodeTextureUniform` | `VisualShaderNodeTexture2DParameter` |
| `VisualShaderNodeTextureUniformTriplanar` | `VisualShaderNodeTextureParameterTriplanar` |
| `VisualShaderNodeTransformMult` | `VisualShaderNode` |
| `VisualShaderNodeTransformUniform` | `VisualShaderNodeTransformParameter` |
| `VisualShaderNodeUniform` | `VisualShaderNodeParameter` |
| `VisualShaderNodeUniformRef` | `VisualShaderNodeParameterRef` |
| `VisualShaderNodeVec3Uniform` | `VisualShaderNodeVec3Parameter` |
| `VisualShaderNodeVectorClamp` | `VisualShaderNodeClamp` |
| `VisualShaderNodeVectorInterp` | `VisualShaderNodeMix` |
| `VisualShaderNodeVectorScalarMix` | `VisualShaderNodeMix` |
| `VisualShaderNodeVectorScalarSmoothStep` | `VisualShaderNodeSmoothStep` |
| `VisualShaderNodeVectorScalarStep` | `VisualShaderNodeStep` |
| `VisualShaderNodeVectorSmoothStep` | `VisualShaderNodeSmoothStep` |
| `WebRTCDataChannelGDNative` | `WebRTCDataChannelExtension` |
| `WebRTCMultiplayer` | `WebRTCMultiplayerPeer` |
| `WebRTCPeerConnectionGDNative` | `WebRTCPeerConnectionExtension` |
| `WindowDialog` | `Window` |
| `XRAnchor` | `XRAnchor3D` |
| `XRController` | `XRController3D` |
| `XROrigin` | `XROrigin3D` |
| `YSort` | `Node2D` |

## Methods

| Godot 3 | Godot 4 | On |
|---|---|---|
| `_get_configuration_warning()` | `_get_configuration_warnings()` | `Node` |
| `_set_current()` | `set_current()` | `Camera2D` |
| `_set_editor_description()` | `set_editor_description()` | `Node` |
| `add_cancel()` | `add_cancel_button()` | `AcceptDialog` |
| `add_central_force()` | `apply_central_force()` | `RigidBody2D` |
| `add_child_below_node()` | `add_sibling()` | `Node` |
| `add_color_override()` | `add_theme_color_override()` | `Control` |
| `add_constant_override()` | `add_theme_constant_override()` | `Control` |
| `add_font_override()` | `add_theme_font_override()` | `Control` |
| `add_force()` | `apply_force()` | `RigidBody2D` |
| `add_icon_override()` | `add_theme_icon_override()` | `Control` |
| `add_scene_import_plugin()` | `add_scene_format_importer_plugin()` | `EditorPlugin` |
| `add_spatial_gizmo_plugin()` | `add_node_3d_gizmo_plugin()` | `EditorPlugin` |
| `add_stylebox_override()` | `add_theme_stylebox_override()` | `Control` |
| `add_torque()` | `apply_torque()` | `RigidBody2D` |
| `agent_set_neighbor_dist()` | `agent_set_neighbor_distance()` | `NavigationServer2D`, `NavigationServer3D` |
| `apply_changes()` | `_apply_changes()` | `EditorPlugin` |
| `body_add_force()` | `body_apply_force()` | `PhysicsServer2D` |
| `body_add_torque()` | `body_apply_torque()` | `PhysicsServer2D` |
| `bumpmap_to_normalmap()` | `bump_map_to_normal_map()` | `Image` |
| `bytes2var()` | `bytes_to_var()` |  |
| `bytes2var_with_objects()` | `bytes_to_var_with_objects()` |  |
| `can_be_hidden()` | `_can_be_hidden()` | `EditorNode3DGizmoPlugin` |
| `can_drop_data()` | `_can_drop_data()` | `Control` |
| `can_generate_small_preview()` | `_can_generate_small_preview()` | `EditorResourcePreviewGenerator` |
| `can_instance()` | `can_instantiate()` | `PackedScene`, `Script` |
| `canvas_light_set_scale()` | `canvas_light_set_texture_scale()` | `RenderingServer` |
| `capture_get_device()` | `get_input_device()` | `AudioServer` |
| `capture_get_device_list()` | `get_input_device_list()` | `AudioServer` |
| `capture_set_device()` | `set_input_device()` | `AudioServer` |
| `center_viewport_to_cursor()` | `center_viewport_to_caret()` | `TextEdit` |
| `change_scene()` | `change_scene_to_file()` | `SceneTree` |
| `change_scene_to()` | `change_scene_to_packed()` | `SceneTree` |
| `clamped()` | `limit_length()` | `Vector2` |
| `clip_polygons_2d()` | `clip_polygons()` | `Geometry2D` |
| `clip_polyline_with_polygon_2d()` | `clip_polyline_with_polygon()` | `Geometry2D` |
| `commit_handle()` | `_commit_handle()` | `EditorNode3DGizmo` |
| `convex_hull_2d()` | `convex_hull()` | `Geometry2D` |
| `create_gizmo()` | `_create_gizmo()` | `EditorNode3DGizmoPlugin` |
| `cursor_get_blink_speed()` | `get_caret_blink_interval()` | `TextEdit` |
| `cursor_get_column()` | `get_caret_column()` | `TextEdit` |
| `cursor_get_line()` | `get_caret_line()` | `TextEdit` |
| `cursor_set_blink_enabled()` | `set_caret_blink_enabled()` | `TextEdit` |
| `cursor_set_blink_speed()` | `set_caret_blink_interval()` | `TextEdit` |
| `cursor_set_column()` | `set_caret_column()` | `TextEdit` |
| `cursor_set_line()` | `set_caret_line()` | `TextEdit` |
| `damped_spring_joint_create()` | `joint_make_damped_spring()` | `PhysicsServer2D` |
| `damped_string_joint_get_param()` | `damped_spring_joint_get_param()` | `PhysicsServer2D` |
| `damped_string_joint_set_param()` | `damped_spring_joint_set_param()` | `PhysicsServer2D` |
| `db2linear()` | `db_to_linear()` |  |
| `dectime()` | `move_toward()` | `GDScript`, `Math functions` |
| `deg2rad()` | `deg_to_rad()` |  |
| `delete_char_at_cursor()` | `delete_char_at_caret()` | `LineEdit` |
| `deselect_items()` | `deselect_all()` | `FileDialog` |
| `dict2inst()` | `dict_to_inst()` |  |
| `disable_plugin()` | `_disable_plugin()` | `EditorPlugin` |
| `drop_data()` | `_drop_data()` | `Control` |
| `exclude_polygons_2d()` | `exclude_polygons()` | `Geometry2D` |
| `find_last()` | `rfind()` | `Array`, `String` |
| `find_node()` | `find_child()` | `Node` |
| `find_scancode_from_string()` | `find_keycode_from_string()` | `OS` |
| `forward_canvas_draw_over_viewport()` | `_forward_canvas_draw_over_viewport()` | `EditorPlugin` |
| `forward_canvas_force_draw_over_viewport()` | `_forward_canvas_force_draw_over_viewport()` | `EditorPlugin` |
| `forward_canvas_gui_input()` | `_forward_canvas_gui_input()` | `EditorPlugin` |
| `forward_spatial_draw_over_viewport()` | `_forward_3d_draw_over_viewport()` | `EditorPlugin` |
| `forward_spatial_force_draw_over_viewport()` | `_forward_3d_force_draw_over_viewport()` | `EditorPlugin` |
| `forward_spatial_gui_input()` | `_forward_3d_gui_input()` | `EditorPlugin` |
| `generate_from_path()` | `_generate_from_path()` | `EditorResourcePreviewGenerator` |
| `generate_small_preview_automatically()` | `_generate_small_preview_automatically()` | `EditorResourcePreviewGenerator` |
| `get_action_list()` | `action_get_events()` | `InputMap` |
| `get_alt()` | `is_alt_pressed()` | `InputEventWithModifiers` |
| `get_animation_process_mode()` | `get_process_callback()` | `AnimationPlayer` |
| `get_applied_force()` | `get_constant_force()` | `RigidBody2D` |
| `get_applied_torque()` | `get_constant_torque()` | `RigidBody2D` |
| `get_audio_bus()` | `get_audio_bus_name()` | `Area3D` |
| `get_bound_child_nodes_to_bone()` | `get_bone_children()` | `Skeleton3D` |
| `get_cancel()` | `get_cancel_button()` | `ConfirmationDialog` |
| `get_caption()` | `_get_caption()` | `AnimationNode` |
| `get_cast_to()` | `get_target_position()` | `RayCast2D`, `RayCast3D` |
| `get_child_by_name()` | `_get_child_by_name()` | `AnimationNode` |
| `get_child_nodes()` | `_get_child_nodes()` | `AnimationNode` |
| `get_closest_point_to_segment_2d()` | `get_closest_point_to_segment()` | `Geometry2D` |
| `get_closest_point_to_segment_uncapped_2d()` | `get_closest_point_to_segment_uncapped()` | `Geometry2D` |
| `get_closest_points_between_segments_2d()` | `get_closest_point_to_segment()` | `Geometry2D` |
| `get_collision_layer_bit()` | `get_collision_layer_value()` | `CSGShape3D`, `and a lot of others like GridMap.` |
| `get_collision_mask_bit()` | `get_collision_mask_value()` | `CSGShape3D`, `and a lot of others like GridMap.` |
| `get_color_types()` | `get_color_type_list()` | `Theme` |
| `get_command()` | `is_command_or_control_pressed()` | `InputEventWithModifiers` |
| `get_constant_types()` | `get_constant_type_list()` | `Theme` |
| `get_control()` | `is_ctrl_pressed()` | `InputEventWithModifiers` |
| `get_cull_mask_bit()` | `get_cull_mask_value()` | `Camera3D` |
| `get_cursor_position()` | `get_caret_column()` | `LineEdit` |
| `get_d()` | `get_distance()` | `LineShape2D` |
| `get_default_length()` | `get_length()` | `Bone2D` |
| `get_depth_bias_enable()` | `get_depth_bias_enabled()` | `RDPipelineRasterizationState` |
| `get_device_list()` | `get_output_device_list()` | `AudioServer` |
| `get_drag_data()` | `_get_drag_data()` | `Control` |
| `get_editor_viewport()` | `get_editor_main_screen()` | `EditorPlugin` |
| `get_enabled_focus_mode()` | `get_focus_mode()` | `BaseButton` |
| `get_endian_swap()` | `is_big_endian()` | `File` |
| `get_final_location()` | `get_final_position()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `get_focus_neighbour()` | `get_focus_neighbor()` | `Control` |
| `get_follow_smoothing()` | `get_position_smoothing_speed()` | `Camera2D` |
| `get_font_types()` | `get_font_type_list()` | `Theme` |
| `get_frame_color()` | `get_color()` | `ColorRect` |
| `get_global_rate_scale()` | `get_playback_speed_scale()` | `AudioServer` |
| `get_gravity_distance_scale()` | `get_gravity_point_unit_distance()` | `Area2D`, `Area3D` |
| `get_h_scrollbar()` | `get_h_scroll_bar()` | `ScrollContainer` |
| `get_handle_name()` | `_get_handle_name()` | `EditorNode3DGizmo` |
| `get_handle_value()` | `_get_handle_value()` | `EditorNode3DGizmo` |
| `get_icon_align()` | `get_icon_alignment()` | `Button` |
| `get_icon_types()` | `get_icon_type_list()` | `Theme` |
| `get_idle_frames()` | `get_process_frames()` | `Engine` |
| `get_import_options()` | `_get_import_options()` | `EditorImportPlugin` |
| `get_import_order()` | `_get_import_order()` | `EditorImportPlugin` |
| `get_importer_name()` | `_get_importer_name()` | `EditorImportPlugin` |
| `get_interior_ambient()` | `get_ambient_color()` | `ReflectionProbe` |
| `get_interior_ambient_energy()` | `get_ambient_color_energy()` | `ReflectionProbe` |
| `get_item_navmesh()` | `get_item_navigation_mesh()` | `MeshLibrary` |
| `get_item_navmesh_transform()` | `get_item_navigation_mesh_transform()` | `MeshLibrary` |
| `get_iterations_per_second()` | `get_physics_ticks_per_second()` | `Engine` |
| `get_last_mouse_speed()` | `get_last_mouse_velocity()` | `Input` |
| `get_layer_mask_bit()` | `get_layer_mask_value()` | `VisualInstance3D` |
| `get_len()` | `get_length()` | `File` |
| `get_max_atlas_size()` | `get_max_texture_size()` | `LightmapGI` |
| `get_metakey()` | `is_meta_pressed()` | `InputEventWithModifiers` |
| `get_motion_remainder()` | `get_remainder()` | `PhysicsTestMotionResult2D` |
| `get_nav_path()` | `get_current_navigation_path()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `get_nav_path_index()` | `get_current_navigation_path_index()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `get_neighbor_dist()` | `get_neighbor_distance()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `get_network_connected_peers()` | `get_peers()` | `Multiplayer API` |
| `get_network_master()` | `get_multiplayer_authority()` | `Node` |
| `get_network_peer()` | `get_multiplayer_peer()` | `Multiplayer API` |
| `get_network_unique_id()` | `get_unique_id()` | `Multiplayer API` |
| `get_next_location()` | `get_next_path_position()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `get_ok()` | `get_ok_button()` | `AcceptDialog` |
| `get_oneshot()` | `get_one_shot()` | `AnimatedTexture` |
| `get_option_visibility()` | `_get_option_visibility()` | `EditorImportPlugin` |
| `get_parameter_default_value()` | `_get_parameter_default_value()` | `AnimationNode` |
| `get_parameter_list()` | `_get_parameter_list()` | `AnimationNode` |
| `get_parent_spatial()` | `get_parent_node_3d()` | `Node3D` |
| `get_pause_mode()` | `get_process_mode()` | `Node` |
| `get_physical_scancode()` | `get_physical_keycode()` | `InputEventKey` |
| `get_physical_scancode_with_modifiers()` | `get_physical_keycode_with_modifiers()` | `InputEventKey` |
| `get_plugin_icon()` | `_get_plugin_icon()` | `EditorPlugin` |
| `get_plugin_name()` | `_get_plugin_name()` | `EditorPlugin` |
| `get_preset_count()` | `_get_preset_count()` | `EditorImportPlugin` |
| `get_render_targetsize()` | `get_render_target_size()` | `XRInterface` |
| `get_result()` | `get_data()` | `JSON` |
| `get_reverb_bus()` | `set_reverb_bus_name()` | `Area3D` |
| `get_rotation_quat()` | `get_rotation_quaternion()` | `Basis` |
| `get_rpc_sender_id()` | `get_remote_sender_id()` | `Multiplayer API` |
| `get_save_extension()` | `_get_save_extension()` | `EditorImportPlugin` |
| `get_scancode()` | `get_keycode()` | `InputEventKey` |
| `get_scancode_string()` | `get_keycode_string()` | `OS` |
| `get_scancode_with_modifiers()` | `get_keycode_with_modifiers()` | `InputEventKey` |
| `get_shader_param()` | `get_shader_parameter()` | `ShaderMaterial` |
| `get_shift()` | `is_shift_pressed()` | `InputEventWithModifiers` |
| `get_slide_count()` | `get_slide_collision_count()` | `CharacterBody2D`, `CharacterBody3D` |
| `get_slips_on_slope()` | `get_slide_on_slope()` | `SeparationRayShape2D`, `SeparationRayShape3D` |
| `get_space_override_mode()` | `get_gravity_space_override_mode()` | `Area2D` |
| `get_spatial_node()` | `get_node_3d()` | `EditorNode3DGizmo` |
| `get_speed()` | `get_velocity()` | `InputEventMouseMotion` |
| `get_stylebox_types()` | `get_stylebox_type_list()` | `Theme` |
| `get_surface_material_count()` | `get_surface_override_material_count()` | `MeshInstance3D` |
| `get_tab_disabled()` | `is_tab_disabled()` | `Tab` |
| `get_tab_hidden()` | `is_tab_hidden()` | `Tab` |
| `get_target_location()` | `get_target_position()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `get_text_align()` | `get_text_alignment()` | `Button` |
| `get_theme_item_types()` | `get_theme_item_type_list()` | `Theme` |
| `get_timer_process_mode()` | `get_timer_process_callback()` | `Timer` |
| `get_translation()` | `get_position()` | `Node3D -- Breaks GLTFNode`, `but it is used rarely.` |
| `get_uniform_name()` | `get_parameter_name()` | `ParameterRef` |
| `get_unit_db()` | `get_volume_db()` | `AudioStreamPlayer3D` |
| `get_unit_offset()` | `get_progress_ratio()` | `PathFollow2D`, `PathFollow3D` |
| `get_use_in_baked_light()` | `is_baking_navigation()` | `GridMap` |
| `get_v_scrollbar()` | `get_v_scroll_bar()` | `ScrollContainer` |
| `get_verts_per_poly()` | `get_vertices_per_polygon()` | `NavigationMesh` |
| `get_visible_name()` | `_get_visible_name()` | `EditorImportPlugin` |
| `get_window_layout()` | `_get_window_layout()` | `EditorPlugin` |
| `get_word_under_cursor()` | `get_word_under_caret()` | `TextEdit` |
| `get_world()` | `get_world_3d()` | `Viewport`, `Node3D` |
| `get_zfar()` | `get_far()` | `Camera3D -- Breaks GLTFCamera` |
| `get_znear()` | `get_near()` | `Camera3D -- Breaks GLTFCamera` |
| `groove_joint_create()` | `joint_make_groove()` | `PhysicsServer2D` |
| `grow_margin()` | `grow_side()` | `Rect2` |
| `handle_menu_selected()` | `_handle_menu_selected()` | `EditorResourcePicker` |
| `handles_type()` | `_handles_type()` | `ResourceFormatLoader` |
| `has_color_override()` | `has_theme_color_override()` | `Control -- Breaks Theme` |
| `has_constant_override()` | `has_theme_constant_override()` | `Control` |
| `has_filter()` | `_has_filter()` | `AnimationNode` |
| `has_font_override()` | `has_theme_font_override()` | `Control` |
| `has_icon_override()` | `has_theme_icon_override()` | `Control` |
| `has_main_screen()` | `_has_main_screen()` | `EditorPlugin` |
| `has_network_peer()` | `has_multiplayer_peer()` | `Multiplayer API` |
| `has_stylebox_override()` | `has_theme_stylebox_override()` | `Control` |
| `http_escape()` | `uri_encode()` | `String` |
| `http_unescape()` | `uri_decode()` | `String` |
| `import_scene_from_other_importer()` | `_import_scene()` | `EditorSceneFormatImporter` |
| `inst2dict()` | `inst_to_dict()` |  |
| `instance_set_surface_material()` | `instance_set_surface_override_material()` | `RenderingServer` |
| `intersect_polygons_2d()` | `intersect_polygons()` | `Geometry2D` |
| `intersect_polyline_with_polygon_2d()` | `intersect_polyline_with_polygon()` | `Geometry2D` |
| `is_a_parent_of()` | `is_ancestor_of()` | `Node` |
| `is_abs_path()` | `is_absolute_path()` | `String` |
| `is_commiting_action()` | `is_committing_action()` | `UndoRedo` |
| `is_doubleclick()` | `is_double_click()` | `InputEventMouseButton` |
| `is_draw_red()` | `is_draw_warning()` | `EditorProperty` |
| `is_follow_smoothing_enabled()` | `is_position_smoothing_enabled()` | `Camera2D` |
| `is_h_drag_enabled()` | `is_drag_horizontal_enabled()` | `Camera2D` |
| `is_handle_highlighted()` | `_is_handle_highlighted()` | `EditorNode3DGizmo`, `EditorNode3DGizmoPlugin` |
| `is_inverting_faces()` | `get_flip_faces()` | `CSGPrimitive3D` |
| `is_network_master()` | `is_multiplayer_authority()` | `Node` |
| `is_network_server()` | `is_server()` | `Multiplayer API` |
| `is_normalmap()` | `is_normal_map()` | `NoiseTexture` |
| `is_refusing_new_network_connections()` | `is_refusing_new_connections()` | `Multiplayer API` |
| `is_region()` | `is_region_enabled()` | `Sprite2D` |
| `is_scancode_unicode()` | `is_keycode_unicode()` | `OS` |
| `is_selectable_when_hidden()` | `_is_selectable_when_hidden()` | `EditorNode3DGizmoPlugin` |
| `is_set_as_toplevel()` | `is_set_as_top_level()` | `CanvasItem` |
| `is_size_override_stretch_enabled()` | `is_size_2d_override_stretch_enabled()` | `SubViewport` |
| `is_sort_enabled()` | `is_y_sort_enabled()` | `Node2D` |
| `is_static_body()` | `is_able_to_sleep()` | `PhysicalBone3D -- Not sure.` |
| `is_v_drag_enabled()` | `is_drag_vertical_enabled()` | `Camera2D` |
| `is_valid_integer()` | `is_valid_int()` | `String` |
| `joint_create_cone_twist()` | `joint_make_cone_twist()` | `PhysicsServer3D` |
| `joint_create_generic_6dof()` | `joint_make_generic_6dof()` | `PhysicsServer3D` |
| `joint_create_hinge()` | `joint_make_hinge()` | `PhysicsServer3D` |
| `joint_create_pin()` | `joint_make_pin()` | `PhysicsServer3D` |
| `joint_create_slider()` | `joint_make_slider()` | `PhysicsServer3D` |
| `line_intersects_line_2d()` | `line_intersects_line()` | `Geometry2D` |
| `linear_interpolate()` | `lerp()` | `Color` |
| `linear2db()` | `linear_to_db()` |  |
| `load_from_globals()` | `load_from_project_settings()` | `InputMap` |
| `load_interactive()` | `load_threaded_request()` | `ResourceLoader -- "load_threaded_request" could be an alternative`, `but it is used differently.` |
| `make_convex_from_brothers()` | `make_convex_from_siblings()` | `CollisionShape3D` |
| `merge_polygons_2d()` | `merge_polygons()` | `Geometry2D` |
| `mesh_surface_get_format()` | `mesh_surface_get_format_attribute_stride()` | `RenderingServer` |
| `mesh_surface_update_region()` | `mesh_surface_update_attribute_region()` | `RenderingServer` |
| `move_to_bottom()` | `move_after()` | `Skeleton3D` |
| `move_to_top()` | `move_before()` | `Skeleton3D` |
| `multimesh_allocate()` | `multimesh_allocate_data()` | `RenderingServer` |
| `normalmap_to_xy()` | `normal_map_to_xy()` | `Image` |
| `offset_polygon_2d()` | `offset_polygon()` | `Geometry2D` |
| `offset_polyline_2d()` | `offset_polyline()` | `Geometry2D` |
| `percent_decode()` | `uri_decode()` | `String` |
| `percent_encode()` | `uri_encode()` | `String` |
| `pin_joint_create()` | `joint_make_pin()` | `PhysicsServer2D` |
| `popup_centered_minsize()` | `popup_centered_clamped()` | `Window` |
| `post_import()` | `_post_import()` | `EditorScenePostImport` |
| `print_stray_nodes()` | `print_orphan_nodes()` | `Node` |
| `property_list_changed_notify()` | `notify_property_list_changed()` | `Object` |
| `rad2deg()` | `rad_to_deg()` |  |
| `rand_range()` | `randf_range()` |  |
| `range_lerp()` | `remap()` |  |
| `recognize()` | `_recognize()` | `ResourceFormatLoader` |
| `regen_normalmaps()` | `regen_normal_maps()` | `ArrayMesh` |
| `region_bake_navmesh()` | `region_bake_navigation_mesh()` | `Navigation3DServer` |
| `region_set_navmesh()` | `region_set_navigation_mesh()` | `Navigation3DServer` |
| `region_set_navpoly()` | `region_set_navigation_polygon()` | `Navigation2DServer` |
| `reload_scripts()` | `reload_open_files()` | `ScriptEditor` |
| `remove_color_override()` | `remove_theme_color_override()` | `Control` |
| `remove_constant_override()` | `remove_theme_constant_override()` | `Control` |
| `remove_font_override()` | `remove_theme_font_override()` | `Control` |
| `remove_icon_override()` | `remove_theme_icon_override()` | `Control` |
| `remove_scene_import_plugin()` | `remove_scene_format_importer_plugin()` | `EditorPlugin` |
| `remove_spatial_gizmo_plugin()` | `remove_node_3d_gizmo_plugin()` | `EditorPlugin` |
| `remove_stylebox_override()` | `remove_theme_stylebox_override()` | `Control` |
| `rename_dependencies()` | `_rename_dependencies()` | `ResourceFormatLoader` |
| `save_external_data()` | `_save_external_data()` | `EditorPlugin` |
| `segment_intersects_segment_2d()` | `segment_intersects_segment()` | `Geometry2D` |
| `set_adjustment_enable()` | `set_adjustment_enabled()` | `Environment` |
| `set_alt()` | `set_alt_pressed()` | `InputEventWithModifiers` |
| `set_anchor_and_margin()` | `set_anchor_and_offset()` | `Control` |
| `set_anchors_and_margins_preset()` | `set_anchors_and_offsets_preset()` | `Control` |
| `set_animation_process_mode()` | `set_process_callback()` | `AnimationPlayer` |
| `set_as_bulk_array()` | `set_buffer()` | `MultiMesh` |
| `set_as_normalmap()` | `set_as_normal_map()` | `NoiseTexture` |
| `set_as_toplevel()` | `set_as_top_level()` | `CanvasItem` |
| `set_audio_bus()` | `set_audio_bus_name()` | `Area3D` |
| `set_cast_to()` | `set_target_position()` | `RayCast2D`, `RayCast3D` |
| `set_collision_layer_bit()` | `set_collision_layer_value()` | `CSGShape3D`, `and a lot of others like GridMap.` |
| `set_collision_mask_bit()` | `set_collision_mask_value()` | `CSGShape3D`, `and a lot of others like GridMap.` |
| `set_column_min_width()` | `set_column_custom_minimum_width()` | `Tree` |
| `set_command()` | `set_meta_pressed()` | `InputEventWithModifiers` |
| `set_control()` | `set_ctrl_pressed()` | `InputEventWithModifiers` |
| `set_create_options()` | `_set_create_options()` | `EditorResourcePicker` |
| `set_cull_mask_bit()` | `set_cull_mask_value()` | `Camera3D` |
| `set_cursor_position()` | `set_caret_column()` | `LineEdit` |
| `set_d()` | `set_distance()` | `WorldMarginShape2D` |
| `set_default_length()` | `set_length()` | `Bone2D` |
| `set_depth_bias_enable()` | `set_depth_bias_enabled()` | `RDPipelineRasterizationState` |
| `set_doubleclick()` | `set_double_click()` | `InputEventMouseButton` |
| `set_draw_red()` | `set_draw_warning()` | `EditorProperty` |
| `set_enable_follow_smoothing()` | `set_position_smoothing_enabled()` | `Camera2D` |
| `set_enabled_focus_mode()` | `set_focus_mode()` | `BaseButton` |
| `set_endian_swap()` | `set_big_endian()` | `File` |
| `set_expand_to_text_length()` | `set_expand_to_text_length_enabled()` | `LineEdit` |
| `set_focus_neighbour()` | `set_focus_neighbor()` | `Control` |
| `set_follow_smoothing()` | `set_position_smoothing_speed()` | `Camera2D` |
| `set_frame_color()` | `set_color()` | `ColorRect` |
| `set_global_rate_scale()` | `set_playback_speed_scale()` | `AudioServer` |
| `set_gravity_distance_scale()` | `set_gravity_point_unit_distance()` | `Area2D`, `Area3D` |
| `set_h_drag_enabled()` | `set_drag_horizontal_enabled()` | `Camera2D` |
| `set_icon_align()` | `set_icon_alignment()` | `Button` |
| `set_interior_ambient()` | `set_ambient_color()` | `ReflectionProbe` |
| `set_interior_ambient_energy()` | `set_ambient_color_energy()` | `ReflectionProbe` |
| `set_invert_faces()` | `set_flip_faces()` | `CSGPrimitive3D` |
| `set_is_initialized()` | `_is_initialized()` | `XRInterface` |
| `set_is_primary()` | `set_primary()` | `XRInterface` |
| `set_item_navmesh()` | `set_item_navigation_mesh()` | `MeshLibrary` |
| `set_item_navmesh_transform()` | `set_item_navigation_mesh_transform()` | `MeshLibrary` |
| `set_iterations_per_second()` | `set_physics_ticks_per_second()` | `Engine` |
| `set_layer_mask_bit()` | `set_layer_mask_value()` | `VisualInstance3D` |
| `set_margins_preset()` | `set_offsets_preset()` | `Control` |
| `set_max_atlas_size()` | `set_max_texture_size()` | `LightmapGI` |
| `set_metakey()` | `set_meta_pressed()` | `InputEventWithModifiers` |
| `set_neighbor_dist()` | `set_neighbor_distance()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `set_network_master()` | `set_multiplayer_authority()` | `Node` |
| `set_network_peer()` | `set_multiplayer_peer()` | `Multiplayer API` |
| `set_oneshot()` | `set_one_shot()` | `AnimatedTexture` |
| `set_physical_scancode()` | `set_physical_keycode()` | `InputEventKey` |
| `set_proximity_fade()` | `set_proximity_fade_enabled()` | `Material` |
| `set_refuse_new_network_connections()` | `set_refuse_new_connections()` | `Multiplayer API` |
| `set_region_filter_clip()` | `set_region_filter_clip_enabled()` | `Sprite2D` |
| `set_reverb_bus()` | `set_reverb_bus_name()` | `Area3D` |
| `set_rotate()` | `set_rotates()` | `PathFollow2D` |
| `set_scancode()` | `set_keycode()` | `InputEventKey` |
| `set_shader_param()` | `set_shader_parameter()` | `ShaderMaterial` |
| `set_shift()` | `set_shift_pressed()` | `InputEventWithModifiers` |
| `set_size_override_stretch()` | `set_size_2d_override_stretch()` | `SubViewport` |
| `set_slips_on_slope()` | `set_slide_on_slope()` | `SeparationRayShape2D`, `SeparationRayShape3D` |
| `set_sort_enabled()` | `set_y_sort_enabled()` | `Node2D` |
| `set_space_override_mode()` | `set_gravity_space_override_mode()` | `Area2D` |
| `set_spatial_node()` | `set_node_3d()` | `EditorNode3DGizmo` |
| `set_speed()` | `set_velocity()` | `InputEventMouseMotion` |
| `set_ssao_edge_sharpness()` | `set_ssao_sharpness()` | `Environment` |
| `set_tab_align()` | `set_tab_alignment()` | `TabContainer` |
| `set_target_location()` | `set_target_position()` | `NavigationAgent2D`, `NavigationAgent3D` |
| `set_text_align()` | `set_text_alignment()` | `Button` |
| `set_timer_process_mode()` | `set_timer_process_callback()` | `Timer` |
| `set_translation()` | `set_position()` | `Node3D -- This breaks GLTFNode`, `but it is used rarely.` |
| `set_uniform_name()` | `set_parameter_name()` | `ParameterRef` |
| `set_unit_db()` | `set_volume_db()` | `AudioStreamPlayer3D` |
| `set_unit_offset()` | `set_progress_ratio()` | `PathFollow2D`, `PathFollow3D` |
| `set_v_drag_enabled()` | `set_drag_vertical_enabled()` | `Camera2D` |
| `set_valign()` | `set_vertical_alignment()` | `Label` |
| `set_verts_per_poly()` | `set_vertices_per_polygon()` | `NavigationMesh` |
| `set_window_layout()` | `_set_window_layout()` | `EditorPlugin` |
| `set_zfar()` | `set_far()` | `Camera3D -- Breaks GLTFCamera.` |
| `set_znear()` | `set_near()` | `Camera3D -- Breaks GLTFCamera.` |
| `shortcut_match()` | `is_match()` | `InputEvent` |
| `skeleton_allocate()` | `skeleton_allocate_data()` | `RenderingServer` |
| `stepify()` | `snapped()` |  |
| `str2var()` | `str_to_var()` |  |
| `surface_update_region()` | `surface_update_attribute_region()` | `ArrayMesh` |
| `to_ascii()` | `to_ascii_buffer()` | `String` |
| `to_utf8()` | `to_utf8_buffer()` | `String` |
| `to_wchar()` | `to_wchar_buffer()` | `String` |
| `track_remove_key_at_position()` | `track_remove_key_at_time()` | `Animation` |
| `triangulate_delaunay_2d()` | `triangulate_delaunay()` | `Geometry2D` |
| `unselect()` | `deselect()` | `ItemList` |
| `unselect_all()` | `deselect_all()` | `ItemList` |
| `update_configuration_warning()` | `update_configuration_warnings()` | `Node` |
| `update_gizmo()` | `update_gizmos()` | `Node3D` |
| `var2bytes()` | `var_to_bytes()` |  |
| `var2bytes_with_objects()` | `var_to_bytes_with_objects()` |  |
| `var2str()` | `var_to_str()` |  |
| `viewport_set_use_arvr()` | `viewport_set_use_xr()` | `RenderingServer` |
| `warp_mouse_position()` | `warp_mouse()` | `Input` |
| `world_to_map()` | `local_to_map()` | `TileMap`, `GridMap` |

## Properties

| Godot 3 | Godot 4 | On |
|---|---|---|
| `as_normalmap` | `as_normal_map` | `NoiseTexture` |
| `bbcode_text` | `text` | `RichTextLabel` |
| `capture_device` | `input_device` | `AudioServer` |
| `caret_blink_speed` | `caret_blink_interval` | `TextEdit`, `LineEdit` |
| `caret_moving_by_right_click` | `caret_move_on_right_click` | `TextEdit` |
| `caret_position` | `caret_column` | `LineEdit` |
| `cast_to` | `target_position` | `RayCast2D`, `RayCast3D` |
| `contacts_reported` | `max_contacts_reported` | `RigidBody` |
| `depth_bias_enable` | `depth_bias_enabled` | `RDPipelineRasterizationState` |
| `drag_margin_bottom` | `drag_bottom_margin` | `Camera2D` |
| `drag_margin_h_enabled` | `drag_horizontal_enabled` | `Camera2D` |
| `drag_margin_left` | `drag_left_margin` | `Camera2D` |
| `drag_margin_right` | `drag_right_margin` | `Camera2D` |
| `drag_margin_top` | `drag_top_margin` | `Camera2D` |
| `drag_margin_v_enabled` | `drag_vertical_enabled` | `Camera2D` |
| `enabled_focus_mode` | `focus_mode` | `BaseButton - Removed` |
| `extra_spacing_bottom` | `spacing_bottom` | `Font` |
| `extra_spacing_top` | `spacing_top` | `Font` |
| `focus_neighbour_bottom` | `focus_neighbor_bottom` | `Control` |
| `focus_neighbour_left` | `focus_neighbor_left` | `Control` |
| `focus_neighbour_right` | `focus_neighbor_right` | `Control` |
| `focus_neighbour_top` | `focus_neighbor_top` | `Control` |
| `follow_viewport_enable` | `follow_viewport_enabled` | `CanvasItem` |
| `global_rate_scale` | `playback_speed_scale` | `AudioServer` |
| `global_translation` | `global_position` | `Node3D` |
| `gravity_distance_scale` | `gravity_point_unit_distance` | `Area(2D/3D)` |
| `gravity_vec` | `gravity_direction` | `Area(2D/3D)` |
| `hint_tooltip` | `tooltip_text` | `Control` |
| `icon_align` | `icon_alignment` | `Button` |
| `invert_enable` | `invert_enabled` | `Polygon2D` |
| `iterations_per_second` | `physics_ticks_per_second` | `Engine` |
| `margin_bottom` | `offset_bottom` | `Control -- Breaks NinePatchRect`, `StyleBox.` |
| `margin_left` | `offset_left` | `Control -- Breaks NinePatchRect`, `StyleBox.` |
| `margin_right` | `offset_right` | `Control -- Breaks NinePatchRect`, `StyleBox.` |
| `margin_top` | `offset_top` | `Control -- Breaks NinePatchRect`, `StyleBox.` |
| `navmesh` | `navigation_mesh` | `NavigationRegion3D` |
| `navpoly` | `navigation_polygon` | `NavigationRegion2D` |
| `neighbor_dist` | `neighbor_distance` | `NavigationAgent2D`, `NavigationAgent3D` |
| `octaves` | `fractal_octaves` | `OpenSimplexNoise -> FastNoiseLite` |
| `offset_h` | `drag_horizontal_offset` | `Camera2D` |
| `offset_v` | `drag_vertical_offset` | `Camera2D` |
| `oneshot` | `one_shot` | `AnimatedTexture` |
| `out_of_range_mode` | `max_polyphony` | `AudioStreamPlayer3D` |
| `pause_mode` | `process_mode` | `Node` |
| `physical_scancode` | `physical_keycode` | `InputEventKey` |
| `proximity_fade_enable` | `proximity_fade_enabled` | `Material` |
| `rect_clip_content` | `clip_contents` | `Control` |
| `rect_global_position` | `global_position` | `Control` |
| `rect_min_size` | `custom_minimum_size` | `Control` |
| `rect_pivot_offset` | `pivot_offset` | `Control` |
| `rect_position` | `position` | `Control` |
| `rect_rotation` | `rotation` | `Control` |
| `rect_scale` | `scale` | `Control` |
| `rect_size` | `size` | `Control` |
| `refuse_new_network_connections` | `refuse_new_connections` | `MultiplayerAPI` |
| `region_filter_clip` | `region_filter_clip_enabled` | `Sprite2D` |
| `reverb_bus_enable` | `reverb_bus_enabled` | `Area3D` |
| `scancode` | `keycode` | `InputEventKey` |
| `size_override_stretch` | `size_2d_override_stretch` | `SubViewport` |
| `slips_on_slope` | `slide_on_slope` | `SeparationRayShape2D` |
| `smoothing_enabled` | `position_smoothing_enabled` | `Camera2D` |
| `smoothing_speed` | `position_smoothing_speed` | `Camera2D` |
| `ss_reflections_depth_tolerance` | `ssr_depth_tolerance` | `Environment` |
| `ss_reflections_enabled` | `ssr_enabled` | `Environment` |
| `ss_reflections_fade_in` | `ssr_fade_in` | `Environment` |
| `ss_reflections_fade_out` | `ssr_fade_out` | `Environment` |
| `ss_reflections_max_steps` | `ssr_max_steps` | `Environment` |
| `syntax_highlighting` | `syntax_highlighter` | `TextEdit` |
| `tangent` | `orthogonal` | `Vector2` |
| `target_location` | `target_position` | `NavigationAgent2D`, `NavigationAgent3D` |
| `toplevel` | `top_level` | `Node` |
| `translation` | `position` | `Node3D` |
| `unit_db` | `volume_db` | `AudioStreamPlayer3D` |
| `unit_offset` | `progress_ratio` | `PathFollow2D`, `PathFollow3D` |

## Signals

| Godot 3 | Godot 4 | On |
|---|---|---|
| `about_to_show` | `about_to_popup` | `Popup` |
| `button_release` | `button_released` | `XRController3D` |
| `cancelled` | `canceled` | `AcceptDialog` |
| `item_double_clicked` | `item_icon_double_clicked` | `Tree` |
| `network_peer_connected` | `peer_connected` | `MultiplayerAPI` |
| `network_peer_disconnected` | `peer_disconnected` | `MultiplayerAPI` |
| `network_peer_packet` | `peer_packet` | `MultiplayerAPI` |
| `node_unselected` | `node_deselected` | `GraphEdit` |
| `offset_changed` | `position_offset_changed` | `GraphNode` |
| `tab_hover` | `tab_hovered` | `TextEdit` |
| `text_entered` | `text_submitted` | `LineEdit` |

## Constants and enums

| Godot 3 | Godot 4 |
|---|---|
| `ALIGN_BEGIN` | `ALIGNMENT_BEGIN` |
| `ALIGN_CENTER` | `ALIGNMENT_CENTER` |
| `ALIGN_END` | `ALIGNMENT_END` |
| `ARRAY_COMPRESS_BASE` | `ARRAY_COMPRESS_FLAGS_BASE` |
| `ARVR_AR` | `XR_AR` |
| `ARVR_EXCESSIVE_MOTION` | `XR_EXCESSIVE_MOTION` |
| `ARVR_EXTERNAL` | `XR_EXTERNAL` |
| `ARVR_INSUFFICIENT_FEATURES` | `XR_INSUFFICIENT_FEATURES` |
| `ARVR_MONO` | `XR_MONO` |
| `ARVR_NONE` | `XR_NONE` |
| `ARVR_NORMAL_TRACKING` | `XR_NORMAL_TRACKING` |
| `ARVR_NOT_TRACKING` | `XR_NOT_TRACKING` |
| `ARVR_STEREO` | `XR_STEREO` |
| `ARVR_UNKNOWN_TRACKING` | `XR_UNKNOWN_TRACKING` |
| `BAKE_ERROR_INVALID_MESH` | `BAKE_ERROR_MESHES_INVALID` |
| `BODY_MODE_CHARACTER` | `BODY_MODE_RIGID_LINEAR` |
| `BUTTON_LEFT` | `MOUSE_BUTTON_LEFT` |
| `BUTTON_MASK_LEFT` | `MOUSE_BUTTON_MASK_LEFT` |
| `BUTTON_MASK_MIDDLE` | `MOUSE_BUTTON_MASK_MIDDLE` |
| `BUTTON_MASK_RIGHT` | `MOUSE_BUTTON_MASK_RIGHT` |
| `BUTTON_MIDDLE` | `MOUSE_BUTTON_MIDDLE` |
| `BUTTON_RIGHT` | `MOUSE_BUTTON_RIGHT` |
| `BUTTON_WHEEL_DOWN` | `MOUSE_BUTTON_WHEEL_DOWN` |
| `BUTTON_WHEEL_LEFT` | `MOUSE_BUTTON_WHEEL_LEFT` |
| `BUTTON_WHEEL_RIGHT` | `MOUSE_BUTTON_WHEEL_RIGHT` |
| `BUTTON_WHEEL_UP` | `MOUSE_BUTTON_WHEEL_UP` |
| `BUTTON_XBUTTON1` | `MOUSE_BUTTON_XBUTTON1` |
| `BUTTON_XBUTTON2` | `MOUSE_BUTTON_XBUTTON2` |
| `CLEAR_MODE_ONLY_NEXT_FRAME` | `CLEAR_MODE_ONCE` |
| `CONNECT_ONESHOT` | `CONNECT_ONE_SHOT` |
| `CONTAINER_PROPERTY_EDITOR_BOTTOM` | `CONTAINER_INSPECTOR_BOTTOM` |
| `CUBEMAP_BACK` | `CUBEMAP_LAYER_BACK` |
| `CUBEMAP_BOTTOM` | `CUBEMAP_LAYER_BOTTOM` |
| `CUBEMAP_FRONT` | `CUBEMAP_LAYER_FRONT` |
| `CUBEMAP_LEFT` | `CUBEMAP_LAYER_LEFT` |
| `CUBEMAP_RIGHT` | `CUBEMAP_LAYER_RIGHT` |
| `CUBEMAP_TOP` | `CUBEMAP_LAYER_TOP` |
| `DAMPED_STRING_DAMPING` | `DAMPED_SPRING_DAMPING` |
| `DAMPED_STRING_REST_LENGTH` | `DAMPED_SPRING_REST_LENGTH` |
| `DAMPED_STRING_STIFFNESS` | `DAMPED_SPRING_STIFFNESS` |
| `FLAG_ALIGN_Y_TO_VELOCITY` | `PARTICLE_FLAG_ALIGN_Y_TO_VELOCITY` |
| `FLAG_DISABLE_Z` | `PARTICLE_FLAG_DISABLE_Z` |
| `FLAG_ROTATE_Y` | `PARTICLE_FLAG_ROTATE_Y` |
| `FUNC_FRAC` | `FUNC_FRACT` |
| `INSTANCE_LIGHTMAP_CAPTURE` | `INSTANCE_LIGHTMAP` |
| `JOINT_6DOF` | `JOINT_TYPE_6DOF` |
| `JOINT_CONE_TWIST` | `JOINT_TYPE_CONE_TWIST` |
| `JOINT_DAMPED_SPRING` | `JOINT_TYPE_DAMPED_SPRING` |
| `JOINT_GROOVE` | `JOINT_TYPE_GROOVE` |
| `JOINT_HINGE` | `JOINT_TYPE_HINGE` |
| `JOINT_PIN` | `JOINT_TYPE_PIN` |
| `JOINT_SLIDER` | `JOINT_TYPE_SLIDER` |
| `KEY_CONTROL` | `KEY_CTRL` |
| `LOOP_PING_PONG` | `LOOP_PINGPONG` |
| `MODE_KINEMATIC` | `FREEZE_MODE_KINEMATIC` |
| `MODE_OPEN_ANY` | `FILE_MODE_OPEN_ANY` |
| `MODE_OPEN_DIR` | `FILE_MODE_OPEN_DIR` |
| `MODE_OPEN_FILE` | `FILE_MODE_OPEN_FILE` |
| `MODE_OPEN_FILES` | `FILE_MODE_OPEN_FILES` |
| `MODE_SAVE_FILE` | `FILE_MODE_SAVE_FILE` |
| `MODE_STATIC` | `FREEZE_MODE_STATIC` |
| `NOTIFICATION_APP_PAUSED` | `NOTIFICATION_APPLICATION_PAUSED` |
| `NOTIFICATION_APP_RESUMED` | `NOTIFICATION_APPLICATION_RESUMED` |
| `NOTIFICATION_INSTANCED` | `NOTIFICATION_SCENE_INSTANTIATED` |
| `NOTIFICATION_PATH_CHANGED` | `NOTIFICATION_PATH_RENAMED` |
| `NOTIFICATION_WM_FOCUS_IN` | `NOTIFICATION_APPLICATION_FOCUS_IN` |
| `NOTIFICATION_WM_FOCUS_OUT` | `NOTIFICATION_APPLICATION_FOCUS_OUT` |
| `NOTIFICATION_WM_UNFOCUS_REQUEST` | `NOTIFICATION_WM_WINDOW_FOCUS_OUT` |
| `PAUSE_MODE_INHERIT` | `PROCESS_MODE_INHERIT` |
| `PAUSE_MODE_PROCESS` | `PROCESS_MODE_ALWAYS` |
| `PAUSE_MODE_STOP` | `PROCESS_MODE_PAUSABLE` |
| `RENDER_DRAW_CALLS_IN_FRAME` | `RENDER_TOTAL_DRAW_CALLS_IN_FRAME` |
| `RENDER_OBJECTS_IN_FRAME` | `RENDER_TOTAL_OBJECTS_IN_FRAME` |
| `SOURCE_GEOMETRY_NAVMESH_CHILDREN` | `SOURCE_GEOMETRY_ROOT_NODE_CHILDREN` |
| `TEXTURE_TYPE_CUBEMAP` | `TEXTURE_LAYERED_CUBEMAP_ARRAY` |
| `TRACKER_LEFT_HAND` | `TRACKER_HAND_LEFT` |
| `TRACKER_RIGHT_HAND` | `TRACKER_HAND_RIGHT` |
| `TYPE_COLOR_ARRAY` | `TYPE_PACKED_COLOR_ARRAY` |
| `TYPE_FLOAT64_ARRAY` | `TYPE_PACKED_FLOAT64_ARRAY` |
| `TYPE_INT_ARRAY` | `TYPE_PACKED_INT32_ARRAY` |
| `TYPE_INT64_ARRAY` | `TYPE_PACKED_INT64_ARRAY` |
| `TYPE_NORMALMAP` | `TYPE_NORMAL_MAP` |
| `TYPE_QUAT` | `TYPE_QUATERNION` |
| `TYPE_RAW_ARRAY` | `TYPE_PACKED_BYTE_ARRAY` |
| `TYPE_REAL` | `TYPE_FLOAT` |
| `TYPE_REAL_ARRAY` | `TYPE_PACKED_FLOAT32_ARRAY` |
| `TYPE_STRING_ARRAY` | `TYPE_PACKED_STRING_ARRAY` |
| `TYPE_TRANSFORM` | `TYPE_TRANSFORM3D` |
| `TYPE_VECTOR2_ARRAY` | `TYPE_PACKED_VECTOR2_ARRAY` |
| `TYPE_VECTOR3_ARRAY` | `TYPE_PACKED_VECTOR3_ARRAY` |

## Colors

Godot 3 color names were lower case words. Godot 4 writes them in upper case with underscores: `Color.aliceblue` is `Color.ALICE_BLUE`, `Color.antiquewhite` is `Color.ANTIQUE_WHITE`, `Color.blanchedalmond` is `Color.BLANCHED_ALMOND`. 146 names follow that rule. `unslop lookup Color.<name>` gives the Godot 4 one.

The engine's table has 87 more rows that are left out. For each, either the Godot 4 name does not exist in Godot 4.8, or the Godot 3 name still means something in Godot 4.
