extends SceneTree
func _init():
	for f in OS.get_cmdline_user_args():
		var r = load("res://assets/" + f)
		var a := AABB(); var first := true
		var meshes := []
		if r is PackedScene:
			var n = r.instantiate()
			for m in n.find_children("*", "MeshInstance3D", true, false): meshes.append([m.mesh, m.transform])
		else: meshes.append([r, Transform3D()])
		for e in meshes:
			var b: AABB = e[1] * e[0].get_aabb()
			if first: a = b; first = false
			else: a = a.merge(b)
		print(f, " pos=", a.position, " size=", a.size)
	quit()
