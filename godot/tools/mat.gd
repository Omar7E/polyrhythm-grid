extends SceneTree
func _init():
	var n = load("res://assets/" + OS.get_cmdline_user_args()[0]).instantiate()
	for m in n.find_children("*", "MeshInstance3D", true, false):
		var mesh: Mesh = m.mesh
		for s in mesh.get_surface_count():
			var mat = mesh.surface_get_material(s)
			if mat is BaseMaterial3D:
				print(m.name, " ", s, " ", mat.resource_name, " alb=", mat.albedo_texture.resource_path if mat.albedo_texture else "-", " col=", mat.albedo_color, " met=", mat.metallic, " mtex=", mat.metallic_texture.resource_path if mat.metallic_texture else "-", " vcol=", mat.vertex_color_use_as_albedo, " transp=", mat.transparency)
	quit()
