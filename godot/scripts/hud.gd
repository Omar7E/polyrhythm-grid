extends CanvasLayer
## On-screen interface: objectives, minimap, prompts, subtitles and dialogue, title/pause/result screens.

var root: Control
var obj_panel: PanelContainer
var obj_title: Label
var obj_lines: Label
var money_l: Label
var prompt_l: Label
var sub_name: Label
var sub_text: Label
var sub_box: PanelContainer
var choices_box: VBoxContainer
var toast_l: Label
var health_bar: ColorRect
var health_bg: ColorRect
var ammo_l: Label
var disguise_l: Label
var susp_l: Label
var minimap: Control
var bigmap: Control
var cross: Control
var hurt_rect: ColorRect
var fade: ColorRect
var title: Control
var pause_menu: Control
var result: Control
var loading_l: Label
var font_title: SystemFont
var trespass_l: Label

var _queue: Array = []
var _line_t := 0.0
var _choice_cb: Callable
var _choices: Array = []
var _dialog_done: Callable
var _in_dialog := false
var _toast_t := 0.0
var _hurt := 0.0
var _show_map := false
var _sub_t := 0.0

const GOLD := Color(0.95, 0.78, 0.42)
const PANEL := Color(0.05, 0.05, 0.06, 0.72)

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	layer = 5
	font_title = SystemFont.new()
	font_title.font_names = ["Georgia", "Times New Roman", "DejaVu Serif", "serif"]
	root = Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	# objective panel
	var op := _panel(Vector2(18, 18), Vector2(380, 0))
	obj_panel = op
	var ov := VBoxContainer.new()
	op.add_child(ov)
	obj_title = _label("", 15, GOLD)
	obj_title.uppercase = true
	ov.add_child(obj_title)
	obj_lines = _label("", 17, Color(0.95, 0.94, 0.9))
	obj_lines.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	obj_lines.custom_minimum_size.x = 360
	ov.add_child(obj_lines)
	# minimap
	minimap = Control.new()
	minimap.position = Vector2(0, 0)
	minimap.size = Vector2(220, 220)
	minimap.clip_contents = true
	minimap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	minimap.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	minimap.position = Vector2(-238, 18)
	minimap.draw.connect(_draw_minimap.bind(minimap, 1.25, true))
	root.add_child(minimap)
	money_l = _label("$0", 20, Color(0.6, 0.95, 0.6))
	money_l.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	money_l.position = Vector2(-238, 244)
	money_l.size = Vector2(220, 24)
	money_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	root.add_child(money_l)
	# bottom left: health, disguise
	health_bg = ColorRect.new()
	health_bg.color = Color(0, 0, 0, 0.55)
	health_bg.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	health_bg.position = Vector2(20, -40)
	health_bg.size = Vector2(240, 10)
	root.add_child(health_bg)
	health_bar = ColorRect.new()
	health_bar.color = Color(0.85, 0.85, 0.8)
	health_bar.size = Vector2(240, 10)
	health_bg.add_child(health_bar)
	disguise_l = _label("", 15, Color(0.9, 0.9, 0.85))
	disguise_l.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	disguise_l.position = Vector2(20, -68)
	root.add_child(disguise_l)
	trespass_l = _label("", 15, Color(1.0, 0.45, 0.35))
	trespass_l.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	trespass_l.position = Vector2(20, -90)
	root.add_child(trespass_l)
	ammo_l = _label("", 20, Color(0.95, 0.94, 0.9))
	ammo_l.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	ammo_l.position = Vector2(-200, -52)
	ammo_l.size = Vector2(180, 30)
	ammo_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	root.add_child(ammo_l)
	# suspicion
	susp_l = _label("", 22, Color(1, 0.8, 0.2))
	susp_l.set_anchors_preset(Control.PRESET_CENTER_TOP)
	susp_l.position = Vector2(-200, 20)
	susp_l.size = Vector2(400, 30)
	susp_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root.add_child(susp_l)
	# prompt
	prompt_l = _label("", 18, Color(1, 1, 1))
	prompt_l.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	prompt_l.position = Vector2(-400, -150)
	prompt_l.size = Vector2(800, 30)
	prompt_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root.add_child(prompt_l)
	# subtitles
	sub_box = PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0, 0, 0, 0.55)
	sb.set_content_margin_all(10)
	sb.set_corner_radius_all(4)
	sub_box.add_theme_stylebox_override("panel", sb)
	sub_box.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	sub_box.position = Vector2(-380, -112)
	sub_box.custom_minimum_size = Vector2(760, 0)
	sub_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sv := VBoxContainer.new()
	sub_box.add_child(sv)
	sub_name = _label("", 14, GOLD)
	sv.add_child(sub_name)
	sub_text = _label("", 19, Color(0.97, 0.96, 0.92))
	sub_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	sub_text.custom_minimum_size.x = 740
	sv.add_child(sub_text)
	sub_box.visible = false
	root.add_child(sub_box)
	choices_box = VBoxContainer.new()
	choices_box.set_anchors_preset(Control.PRESET_CENTER)
	choices_box.position = Vector2(-220, 40)
	choices_box.custom_minimum_size = Vector2(440, 0)
	choices_box.add_theme_constant_override("separation", 6)
	root.add_child(choices_box)
	toast_l = _label("", 20, Color(1, 1, 1))
	toast_l.set_anchors_preset(Control.PRESET_CENTER_TOP)
	toast_l.position = Vector2(-400, 70)
	toast_l.size = Vector2(800, 30)
	toast_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root.add_child(toast_l)
	cross = Control.new()
	cross.set_anchors_preset(Control.PRESET_CENTER)
	cross.mouse_filter = Control.MOUSE_FILTER_IGNORE
	cross.draw.connect(func():
		for d in [Vector2(1, 0), Vector2(-1, 0), Vector2(0, 1), Vector2(0, -1)]:
			cross.draw_line(d * 4.0, d * 11.0, Color(1, 1, 1, 0.9), 2.0)
		cross.draw_circle(Vector2.ZERO, 1.5, Color(1, 1, 1, 0.9)))
	cross.visible = false
	root.add_child(cross)
	hurt_rect = ColorRect.new()
	hurt_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	hurt_rect.color = Color(0.6, 0.0, 0.0, 0.0)
	hurt_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(hurt_rect)
	bigmap = Control.new()
	bigmap.set_anchors_preset(Control.PRESET_FULL_RECT)
	bigmap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bigmap.visible = false
	bigmap.draw.connect(_draw_bigmap)
	root.add_child(bigmap)
	fade = ColorRect.new()
	fade.set_anchors_preset(Control.PRESET_FULL_RECT)
	fade.color = Color(0, 0, 0, 0)
	fade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(fade)
	loading_l = _label("Building Port Meridian…", 22, Color(0.9, 0.88, 0.82))
	loading_l.set_anchors_preset(Control.PRESET_CENTER)
	loading_l.position = Vector2(-200, -12)
	loading_l.size = Vector2(400, 30)
	loading_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_build_title()
	_build_pause()
	root.add_child(loading_l)

func _label(t: String, size: int, col: Color) -> Label:
	var l := Label.new()
	l.text = t
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.85))
	l.add_theme_constant_override("outline_size", 4)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l

func _panel(pos: Vector2, size: Vector2) -> PanelContainer:
	var p := PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = PANEL
	sb.set_content_margin_all(12)
	sb.border_width_left = 3
	sb.border_color = GOLD
	p.add_theme_stylebox_override("panel", sb)
	p.position = pos
	p.custom_minimum_size = size
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(p)
	return p

func _button(text: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.add_theme_font_size_override("font_size", 18)
	var n := StyleBoxFlat.new()
	n.bg_color = Color(0.08, 0.08, 0.09, 0.85)
	n.border_width_left = 3
	n.border_color = GOLD
	n.set_content_margin_all(10)
	var h := n.duplicate()
	h.bg_color = Color(0.25, 0.2, 0.12, 0.95)
	b.add_theme_stylebox_override("normal", n)
	b.add_theme_stylebox_override("hover", h)
	b.add_theme_stylebox_override("pressed", h)
	b.add_theme_stylebox_override("focus", n)
	b.alignment = HORIZONTAL_ALIGNMENT_LEFT
	b.pressed.connect(func():
		G.sfx.ui()
		cb.call())
	return b

# ---------------------------------------------------------------- screens

func _build_title() -> void:
	title = Control.new()
	title.set_anchors_preset(Control.PRESET_FULL_RECT)
	title.visible = false
	root.add_child(title)
	var shade := ColorRect.new()
	shade.set_anchors_preset(Control.PRESET_FULL_RECT)
	shade.color = Color(0, 0, 0, 0.35)
	shade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	title.add_child(shade)
	var v := VBoxContainer.new()
	v.set_anchors_preset(Control.PRESET_CENTER_LEFT)
	v.position = Vector2(80, -200)
	v.add_theme_constant_override("separation", 10)
	title.add_child(v)
	var t := _label("PALE LEDGER", 76, Color(0.96, 0.94, 0.9))
	t.add_theme_font_override("font", font_title)
	t.add_theme_constant_override("outline_size", 8)
	v.add_child(t)
	var st := _label("PORT MERIDIAN", 20, GOLD)
	v.add_child(st)
	var gap := Control.new()
	gap.custom_minimum_size.y = 30
	v.add_child(gap)
	var b := _button("   Begin   ", func(): G.mission.begin())
	b.custom_minimum_size = Vector2(260, 0)
	v.add_child(b)
	var help := _label("WASD move · Mouse look · Shift run · C crouch · Space jump\nRMB aim · LMB shoot · R reload · E talk / use / car · Q subdue · F take disguise\nM map · N voices on/off · P pause · Enter skip line · 1-4 dialogue choices", 15, Color(0.85, 0.84, 0.8))
	v.add_child(help)
	var credit := _label("Built with Godot. Art: Quaternius (CC0).", 13, Color(0.7, 0.7, 0.68))
	v.add_child(credit)

func _build_pause() -> void:
	pause_menu = Control.new()
	pause_menu.set_anchors_preset(Control.PRESET_FULL_RECT)
	pause_menu.visible = false
	root.add_child(pause_menu)
	var shade := ColorRect.new()
	shade.set_anchors_preset(Control.PRESET_FULL_RECT)
	shade.color = Color(0, 0, 0, 0.6)
	pause_menu.add_child(shade)
	var v := VBoxContainer.new()
	v.set_anchors_preset(Control.PRESET_CENTER)
	v.position = Vector2(-150, -80)
	v.add_theme_constant_override("separation", 10)
	pause_menu.add_child(v)
	var t := _label("PAUSED", 40, Color(0.96, 0.94, 0.9))
	t.add_theme_font_override("font", font_title)
	v.add_child(t)
	var b := _button("   Resume   ", func(): set_paused(false))
	b.custom_minimum_size = Vector2(300, 0)
	v.add_child(b)
	v.add_child(_button("   Voices: on / off   ", func():
		G.voices_on = not G.voices_on
		toast("Voices " + ("on" if G.voices_on else "off"))))

func set_paused(p: bool) -> void:
	get_tree().paused = p
	pause_menu.visible = p
	if p:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		G.stop_speech()
	else:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func loading(on: bool) -> void:
	loading_l.visible = on

func show_title(on: bool) -> void:
	title.visible = on
	for n in [obj_panel, minimap, money_l, health_bg, ammo_l, disguise_l]:
		n.visible = not on

func blocking() -> bool:
	return title.visible or pause_menu.visible or (result != null and result.visible) or not _choices.is_empty()

func show_result(heading: String, rows: Array, cb: Callable) -> void:
	if result:
		result.queue_free()
	result = Control.new()
	result.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.add_child(result)
	var shade := ColorRect.new()
	shade.set_anchors_preset(Control.PRESET_FULL_RECT)
	shade.color = Color(0, 0, 0, 0.55)
	result.add_child(shade)
	var v := VBoxContainer.new()
	v.set_anchors_preset(Control.PRESET_CENTER)
	v.position = Vector2(-260, -200)
	v.custom_minimum_size = Vector2(520, 0)
	v.add_theme_constant_override("separation", 8)
	result.add_child(v)
	var t := _label(heading, 44, Color(0.96, 0.94, 0.9))
	t.add_theme_font_override("font", font_title)
	v.add_child(t)
	for r in rows:
		var h := HBoxContainer.new()
		var a := _label(r[0], 18, Color(0.8, 0.8, 0.76))
		a.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		h.add_child(a)
		h.add_child(_label(r[1], 18, GOLD if r.size() < 3 else r[2]))
		v.add_child(h)
	var gap := Control.new()
	gap.custom_minimum_size.y = 16
	v.add_child(gap)
	v.add_child(_button("   Continue   ", func():
		result.visible = false
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		cb.call()))
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

# ---------------------------------------------------------------- text

func set_objective(title_text: String, lines: Array) -> void:
	obj_title.text = title_text
	obj_lines.text = "\n".join(lines.map(func(l): return "•  " + l))

func prompt(t: String) -> void:
	if _in_dialog:
		t = ""
	prompt_l.text = t

func toast(t: String, dur := 3.0) -> void:
	toast_l.text = t
	_toast_t = dur

func bark(p, text: String) -> void:
	if p == null or G.player == null:
		return
	var d: float = p.position.distance_to(G.player.position)
	if d > 22.0 or _in_dialog:
		return
	var who: String = p.display_name if p.display_name != "" else _role_name(p)
	_subtitle(who, text, 2.6)
	if d < 14.0:
		G.speak(who + str(p.get_instance_id()), text, p.pitch)

func _role_name(p) -> String:
	match p.role:
		"guard", "goon":
			return "Guard"
		"enforcer":
			return "Head of Security"
		"staff":
			return "Waiter"
		_:
			return "Passer-by"

func _subtitle(who: String, text: String, dur: float) -> void:
	sub_name.text = who
	sub_text.text = text
	sub_box.visible = true
	_sub_t = dur

## Plays a conversation: entries are {who, text, pitch} or {choices: [{text, then: [...], cb, loop, end}]}.
func dialog(entries: Array, done := Callable()) -> void:
	_queue = entries.duplicate()
	_dialog_done = done
	_in_dialog = true
	G.player.locked = true
	_next_line()

func radio(entries: Array, done := Callable()) -> void:
	# a phone call plays while the player keeps control
	_queue = entries.duplicate()
	_dialog_done = done
	_in_dialog = false
	_next_line()

func _next_line() -> void:
	if _queue.is_empty():
		_end_dialog()
		return
	var e: Dictionary = _queue.pop_front()
	if e.has("choices"):
		_show_choices(e.choices, e)
		return
	if e.has("cb"):
		e.cb.call()
		_next_line()
		return
	_subtitle(e.who, e.text, 99.0)
	_line_t = clampf(e.text.length() * 0.065, 2.2, 9.0)
	G.speak(e.who, e.text, e.get("pitch", 1.0))

func _show_choices(opts: Array, entry: Dictionary) -> void:
	_choices = opts
	_choice_entry = entry
	sub_box.visible = false
	for c in choices_box.get_children():
		c.queue_free()
	for i in opts.size():
		var o: Dictionary = opts[i]
		var b := _button("  %d.  %s" % [i + 1, o.text], _pick.bind(i, entry))
		choices_box.add_child(b)
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _pick(i: int, entry: Dictionary) -> void:
	var o: Dictionary = _choices[i]
	_choices = []
	for c in choices_box.get_children():
		c.queue_free()
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	var then: Array = o.get("then", []).duplicate()
	if o.get("loop", false):
		then.append(entry)
	if o.has("cb"):
		then.append({"cb": o.cb})
	_queue = then + _queue
	if o.get("end", false):
		_queue = then
	_next_line()

func _end_dialog() -> void:
	var was := _in_dialog
	_in_dialog = false
	sub_box.visible = false
	_sub_t = 0.0
	if G.player:
		G.player.locked = false
	if was or _dialog_done.is_valid():
		var cb := _dialog_done
		_dialog_done = Callable()
		if cb.is_valid():
			cb.call()

func talking() -> bool:
	return _in_dialog or not _queue.is_empty() or not _choices.is_empty()

func hurt(_from: Vector3) -> void:
	_hurt = 0.45

# ---------------------------------------------------------------- per frame

func _unhandled_input(e: InputEvent) -> void:
	if e.is_action_pressed("pause") and G.started:
		if not (result and result.visible) and _choices.is_empty():
			set_paused(not get_tree().paused)
	if get_tree().paused:
		return
	if e.is_action_pressed("map") and G.started:
		_show_map = not _show_map
	if e.is_action_pressed("voices"):
		G.voices_on = not G.voices_on
		toast("Voices " + ("on" if G.voices_on else "off"))
		if not G.voices_on:
			G.stop_speech()
	if not _choices.is_empty():
		for i in _choices.size():
			if e.is_action_pressed("choice%d" % (i + 1)):
				G.sfx.ui()
				_pick(i, _current_choice_entry())
				return
	if e.is_action_pressed("skip") and _line_t > 0.0:
		_line_t = 0.01

var _choice_entry := {}
func _current_choice_entry() -> Dictionary:
	return _choice_entry

func _process(dt: float) -> void:
	if get_tree().paused:
		return
	if _line_t > 0.0:
		_line_t -= dt
		if _line_t <= 0.0:
			_next_line()
	elif _sub_t > 0.0:
		_sub_t -= dt
		if _sub_t <= 0.0:
			sub_box.visible = false
	if _toast_t > 0.0:
		_toast_t -= dt
		toast_l.modulate.a = clampf(_toast_t, 0.0, 1.0)
	_hurt = maxf(0.0, _hurt - dt)
	if G.player == null or not G.started:
		return
	var pl = G.player
	hurt_rect.color.a = _hurt * 0.6 + (0.25 * (1.0 - pl.health / 100.0) if pl.health < 45.0 else 0.0)
	health_bar.size.x = 240.0 * pl.health / 100.0
	health_bar.color = Color(0.85, 0.85, 0.8) if pl.health > 40.0 else Color(0.9, 0.3, 0.25)
	ammo_l.text = "%d / %d" % [pl.ammo, pl.reserve] if (pl.aiming or pl.reload_t > 0.0) else ""
	disguise_l.text = "Disguise: " + G.mission.outfit_name(pl.disguise)
	trespass_l.text = "TRESPASSING" if pl.trespassing() else ("WEAPON VISIBLE" if pl.aiming else "")
	cross.visible = pl.aiming and pl.car == null
	money_l.text = "$" + _fmt(G.money)
	var maxs := 0.0
	var combat := false
	for p in G.people:
		if p.alive and not p.ko and p.is_guard():
			maxs = maxf(maxs, p.suspicion)
			if p.state == "combat":
				combat = true
	if combat:
		susp_l.text = "COMBAT"
		susp_l.modulate = Color(1, 0.3, 0.25)
	elif maxs > 0.05:
		susp_l.text = "SUSPICIOUS  " + "|".repeat(int(maxs * 20.0))
		susp_l.modulate = Color(1, 0.85, 0.3)
	else:
		susp_l.text = ""
	minimap.queue_redraw()
	bigmap.visible = _show_map
	if _show_map:
		bigmap.queue_redraw()

func _fmt(n: int) -> String:
	var s := str(n)
	var out := ""
	while s.length() > 3:
		out = "," + s.substr(s.length() - 3) + out
		s = s.substr(0, s.length() - 3)
	return s + out

# ---------------------------------------------------------------- maps

func _draw_minimap(c: Control, scale: float, follow: bool) -> void:
	if G.world == null:
		return
	var size := c.size
	c.draw_rect(Rect2(Vector2.ZERO, size), Color(0.17, 0.22, 0.12, 0.9))
	var pp: Vector3 = G.player.position if G.player else Vector3.ZERO
	var center := size / 2.0
	var w2m := func(p: Vector3) -> Vector2:
		return center + Vector2(p.x - pp.x, p.z - pp.z) * scale
	_draw_city(c, w2m, scale)
	if G.player:
		_draw_player_arrow(c, center)
	c.draw_rect(Rect2(Vector2.ZERO, size), Color(GOLD, 0.8), false, 2.0)

func _draw_city(c: Control, w2m: Callable, scale: float) -> void:
	var w = G.world
	var e: float = w.HALF + 9.0
	c.draw_rect(Rect2(w2m.call(Vector3(-e, 0, -e)), Vector2(2 * e, 2 * e) * scale), Color(0.3, 0.3, 0.32))
	# Highway 9
	c.draw_rect(Rect2(w2m.call(Vector3(-e - 420.0, 0, -6.0)), Vector2(420.0, 12.0) * scale), Color(0.3, 0.3, 0.32))
	for k in w.lots:
		var l: Dictionary = w.lots[k]
		var r: Rect2 = l.rect
		var col := Color(0.62, 0.6, 0.56)
		match l.kind:
			"park":
				col = Color(0.3, 0.45, 0.22)
			"tower":
				col = Color(0.5, 0.55, 0.62)
			"hotel":
				col = Color(0.75, 0.62, 0.4)
			"precinct":
				col = Color(0.42, 0.5, 0.7)
			"docks":
				col = Color(0.45, 0.42, 0.38)
		c.draw_rect(Rect2(w2m.call(Vector3(r.position.x, 0, r.position.y)), r.size * scale), col)
	for rr in w.restricted:
		var r: Rect2 = rr.rect
		c.draw_rect(Rect2(w2m.call(Vector3(r.position.x, 0, r.position.y)), r.size * scale), Color(0.9, 0.2, 0.15, 0.35))
	for car in G.cars:
		c.draw_circle(w2m.call(car.position), maxf(1.5, 1.6 * scale), Color(0.85, 0.85, 0.9, 0.7))
	for p in G.people:
		if p.alive and not p.ko and p.state == "combat":
			c.draw_circle(w2m.call(p.position), 3.0, Color(1, 0.2, 0.15))
	if G.mission:
		for m in G.mission.markers():
			var q: Vector2 = w2m.call(m.pos)
			var inside := Rect2(Vector2.ZERO, c.size).has_point(q)
			if not inside:
				var ctr := c.size / 2.0
				var d := (q - ctr)
				var k := minf((c.size.x / 2.0 - 8.0) / maxf(absf(d.x), 0.01), (c.size.y / 2.0 - 8.0) / maxf(absf(d.y), 0.01))
				q = ctr + d * minf(k, 1.0)
			c.draw_circle(q, 6.0, Color(0, 0, 0, 0.6))
			c.draw_circle(q, 4.5, m.col)
			if m.has("label") and scale < 1.0:
				c.draw_string(ThemeDB.fallback_font, q + Vector2(8, 5), m.label, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color(1, 1, 1))

func _draw_player_arrow(c: Control, at: Vector2) -> void:
	var a: float = G.player.yaw if G.player.car == null else G.player.car.yaw
	var f := Vector2(sin(a), cos(a))
	var r := Vector2(f.y, -f.x)
	c.draw_colored_polygon(PackedVector2Array([at + f * 8.0, at - f * 5.0 + r * 5.0, at - f * 2.5, at - f * 5.0 - r * 5.0]), Color(1, 1, 1))

func _draw_bigmap() -> void:
	if G.world == null or G.player == null:
		return
	var s := bigmap.size
	bigmap.draw_rect(Rect2(Vector2.ZERO, s), Color(0, 0, 0, 0.75))
	var scale := minf(s.x, s.y) / 620.0
	var center := s / 2.0 + Vector2(60, 0) * scale
	var w2m := func(p: Vector3) -> Vector2:
		return center + Vector2(p.x, p.z) * scale
	_draw_city(bigmap, w2m, scale)
	var w = G.world
	bigmap.draw_string(ThemeDB.fallback_font, w2m.call(w.spots.hotel_gate) + Vector2(-40, 30), "The Marlowe", HORIZONTAL_ALIGNMENT_LEFT, -1, 15, GOLD)
	bigmap.draw_string(ThemeDB.fallback_font, w2m.call(w.spots.board) + Vector2(-50, 24), "Precinct", HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(0.7, 0.8, 1.0))
	bigmap.draw_string(ThemeDB.fallback_font, w2m.call(w.spots.park) + Vector2(-40, 0), "Linden Park", HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(0.7, 1.0, 0.7))
	bigmap.draw_string(ThemeDB.fallback_font, w2m.call(w.spots.yard) + Vector2(-40, 0), "Freight Yard", HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(0.9, 0.85, 0.8))
	bigmap.draw_string(ThemeDB.fallback_font, w2m.call(Vector3(-w.HALF - 300.0, 0, -20.0)), "Hwy 9 to San Ysidro valley", HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(0.9, 0.9, 0.85))
	_draw_player_arrow(bigmap, w2m.call(G.player.position))
	bigmap.draw_string(ThemeDB.fallback_font, Vector2(30, 40), "PORT MERIDIAN  ·  [M] close", HORIZONTAL_ALIGNMENT_LEFT, -1, 20, GOLD)
