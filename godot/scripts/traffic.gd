extends Node3D
## Spawns traffic on the street grid and parks cars along the kerbs.

func build(count: int) -> void:
	var w = G.world
	var made := 0
	var tries := 0
	while made < count and tries < 400:
		tries += 1
		var a := Vector2i(G.rng.randi_range(0, w.NB), G.rng.randi_range(0, w.NB))
		var dirs := [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]
		var b: Vector2i = a + dirs[G.rng.randi() % 4]
		if b.x < 0 or b.y < 0 or b.x > w.NB or b.y > w.NB:
			continue
		var c := add_car(Car.KINDS[G.rng.randi() % Car.KINDS.size()], Vector3.ZERO, 0.0)
		c.start_ai(a, b, G.rng.randf_range(0.25, 0.75))
		c.cruise = G.rng.randf_range(9.0, 13.0)
		c.driver_sex = "m" if G.rng.randf() < 0.6 else "f"
		made += 1
	# parked cars on the outer lane, away from intersections
	for i in 22:
		var line := G.rng.randi_range(0, w.NB)
		var seg := G.rng.randi_range(0, w.NB - 1)
		var t: float = w.road(seg) + 18.0 + G.rng.randf() * (w.P - 36.0)
		var s := -1.0 if G.rng.randf() < 0.5 else 1.0
		var along_x := G.rng.randf() < 0.5
		var p := Vector3(t, 0, w.road(line) + s * 4.6) if along_x else Vector3(w.road(line) + s * 4.6, 0, t)
		var rot := (PI / 2.0 if s > 0 else -PI / 2.0) if along_x else (0.0 if s < 0 else PI)
		if _clear(p):
			add_car(Car.KINDS[G.rng.randi() % Car.KINDS.size()], p, rot)

func _clear(p: Vector3) -> bool:
	for c in G.cars:
		if c.position.distance_to(p) < 7.0:
			return false
	return true

func add_car(kind: String, p: Vector3, rot: float) -> Car:
	var c := Car.new()
	add_child(c)
	c.setup(kind, p, rot)
	G.cars.append(c)
	return c
