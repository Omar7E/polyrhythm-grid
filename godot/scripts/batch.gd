class_name Batch
extends RefCounted
## Collects many placements of the same meshes and turns them into MultiMesh nodes (one draw per surface).

var items := {}

func add(path: String, xf: Transform3D) -> void:
	for e in A.meshes_of(path):
		add_mesh(e.mesh, xf * e.xf)

func add_mesh(m: Mesh, xf: Transform3D) -> void:
	if not items.has(m):
		items[m] = []
	items[m].append(xf)

func build(parent: Node3D, origin: Vector3, vis_end := 0.0, shadow := true, vis_begin := 0.0, mat_override: Material = null) -> void:
	var inv := Transform3D(Basis(), -origin)
	for m in items:
		var arr: Array = items[m]
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = m
		mm.instance_count = arr.size()
		for i in arr.size():
			mm.set_instance_transform(i, inv * arr[i])
		var mi := MultiMeshInstance3D.new()
		mi.multimesh = mm
		mi.position = origin
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if mat_override:
			mi.material_override = mat_override
		if vis_end > 0.0:
			mi.visibility_range_end = vis_end
			mi.visibility_range_end_margin = 15.0
		if vis_begin > 0.0:
			mi.visibility_range_begin = vis_begin
			mi.visibility_range_begin_margin = 15.0
		parent.add_child(mi)
	items.clear()
