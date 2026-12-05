extends Node
# Writes the list of asset files the game loads, for the export filter.
var f := 0
func _ready():
	add_child(load("res://scenes/main.tscn").instantiate())
func _process(_dt):
	if G.mission == null:
		return
	f += 1
	if f < 5:
		return
	for k in Car.KINDS:
		A.res("res://assets/cars/%s.obj" % k)
	for h in ["Hair_SimpleParted", "Hair_Buzzed", "Hair_Long", "Hair_Buns", "Hair_Beard"]:
		A.res("res://assets/hair/%s.gltf" % h)
	var out := FileAccess.open("res://build/used.txt", FileAccess.WRITE)
	for k in A._res.keys():
		out.store_line(k)
	out.close()
	print("USED ", A._res.size())
	get_tree().quit()
