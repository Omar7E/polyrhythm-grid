extends SceneTree
# Build the world and save screenshots from a few cameras: godot --script tools/shot_city.gd -- outprefix
var frames := 0
var cams := []
var world
func _init():
	var out: String = OS.get_cmdline_user_args()[0]
	world = load("res://scripts/world.gd").new()
	get_root().add_child.call_deferred(world)
	get_root().size = Vector2i(1280, 720)
	process_frame.connect(func():
		frames += 1
		if frames == 2:
			var t0 = Time.get_ticks_msec()
			world.build()
			print("build ms ", Time.get_ticks_msec() - t0)
			var cam := Camera3D.new(); cam.far = 3000; world.add_child(cam)
			cams = [
				[Vector3(-40, 60, 160), Vector3(40, 10, 0)],
				[Vector3(-35, 1.7, 82), Vector3(-10, 4, 60)],
				[Vector3(110, 25, 110), Vector3(105, 0, 50)],
				[Vector3(-300, 30, 40), Vector3(-100, 0, 0)],
			]
		if frames > 6 and (frames - 6) % 6 == 0:
			var k = (frames - 6) / 6 - 1
			if k >= 0 and k < cams.size() + 1:
				if k > 0:
					get_root().get_texture().get_image().save_png(out + "_%d.png" % (k - 1))
				if k < cams.size():
					var cam: Camera3D = world.get_child(world.get_child_count() - 1)
					cam.look_at_from_position(cams[k][0], cams[k][1])
			if k >= cams.size():
				print("fps-ish ", Engine.get_frames_per_second(), " prims ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME), " draws ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME))
				quit())
