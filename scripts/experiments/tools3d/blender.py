# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs inside Blender: looks at what the two 3D tools made. It imports one .glb and nothing else.
#
#   Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python blender.py -- views eagle.glb out_dir
#   Blender ... -- push|truck|pan|orbit scene.glb out_dir camera.json <metres or degrees> [fit]
import json
import math
import sys

import bpy
from mathutils import Vector

mode, glb, out, *rest = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.view_settings.view_transform = "Standard"
scene.world = bpy.data.worlds.new("w")
meshes = [o for o in scene.objects if o.type == "MESH"]
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
r = scene.render


def views():
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.78, 0.82, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 2.5
    scene.collection.objects.link(sun)
    corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector(map(min, zip(*corners)))
    hi = Vector(map(max, zip(*corners)))
    mid, size = (lo + hi) / 2, (hi - lo).length
    print("SIZE", tuple(hi - lo), "faces", sum(len(o.data.polygons) for o in meshes), "images", [i.name for i in bpy.data.images])
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = size * 0.95
    r.resolution_x = r.resolution_y = 720
    for i, yaw in enumerate((0, 45, 90, 180)):
        a = math.radians(yaw)
        away = Vector((math.sin(a), -math.cos(a), 0.2)).normalized()
        cam.location = mid + away * size * 2
        cam.rotation_euler = (-away).to_track_quat("-Z", "Y").to_euler()
        sun.rotation_euler = (-(away + Vector((0.5, 0, 0.8)))).to_track_quat("-Z", "Y").to_euler()
        r.filepath = f"{out}/view{i}.png"
        bpy.ops.render.render(write_still=True)


def smooth(f):
    t = (f - 1) / 71
    return t * t * (3 - 2 * t)


def path(move, amount, t, pivot):
    """Camera place and turn (radians, left positive) at t in 0..1. The picture's own camera is the origin, looking along +Y."""
    side = 2 * t - 1
    if move == "push":  # metres forward
        return (0, amount * t, 0), 0
    if move == "truck":  # metres either side, looking ahead
        return (amount * side, 0, 0), 0
    a = math.radians(amount) * side
    if move == "pan":  # degrees either side, left to right
        return (0, 0, 0), -a
    if move == "orbit":  # degrees either side, around the middle distance
        return (pivot * math.sin(a), pivot * (1 - math.cos(a)), 0), a
    raise SystemExit(f"no move called {move}")


def fitted(c, degrees):
    """The widest lens (tangent of its half width) that keeps a pan of that many degrees either side inside the picture."""
    tall = r.resolution_y / r.resolution_x
    left, right = c["cx"] / c["fx"], (c["width"] - c["cx"]) / c["fx"]
    up, down = c["cy"] / c["fy"], (c["height"] - c["cy"]) / c["fy"]
    turn = math.radians(degrees)

    def inside(half):
        for a in (-turn, turn):
            for x in (-half, half):
                ahead = math.cos(a) - x * math.sin(a)
                across, high = (math.sin(a) + x * math.cos(a)) / ahead, half * tall / ahead
                if not (-left < across < right and high < min(up, down)):
                    return False
        return True

    half = 1.0
    while not inside(half * 1.01):
        half *= 0.995
    return half


def glow(tree, colour):
    """The picture is its own light: show a colour as it is."""
    e = tree.nodes.new("ShaderNodeEmission")
    if isinstance(colour, tuple):
        e.inputs["Color"].default_value = colour
    else:
        tree.links.new(colour, e.inputs["Color"])
    tree.links.new(e.outputs[0], next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])


def flat(name, colour):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    glow(m.node_tree, colour)
    return m


def marks():
    """Stills at five moments: red where a face spans a depth jump over 10% (stretched), black elsewhere."""
    for o in meshes:
        depth = [(o.matrix_world @ v.co).y for v in o.data.vertices]
        o.data.materials.clear()
        o.data.materials.append(flat("sound", (0, 0, 0, 1)))
        o.data.materials.append(flat("stretched", (1, 0, 0, 1)))
        for p in o.data.polygons:
            ends = [depth[v] for v in p.vertices]
            p.material_index = max(ends) > 1.1 * min(ends)
    for f in (1, 19, 36, 54, 72):
        scene.frame_set(f)
        r.filepath = f"{out}/mark{f:04d}.png"
        bpy.ops.render.render(write_still=True)


def moved(move):
    c = json.load(open(rest[0]))
    amount = float(rest[1])
    for m in bpy.data.materials:
        tex = next((n for n in m.node_tree.nodes if n.type == "TEX_IMAGE"), None) if m.node_tree else None
        if tex:
            glow(m.node_tree, tex.outputs["Color"])
    # Magenta is a hole: nothing of the scene is there.
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 0, 1, 1)
    r.resolution_x, r.resolution_y = 480, 846
    r.fps, scene.frame_start, scene.frame_end = 24, 1, 72
    scene.eevee.taa_render_samples = 16
    cam.data.sensor_fit = "HORIZONTAL"
    if "fit" in rest:
        cam.data.angle = 2 * math.atan(fitted(c, amount))
    else:
        # 1% tighter than the picture's own lens, so the mesh's half-pixel border never shows.
        cam.data.angle = 2 * math.atan(c["width"] / 2 / (c["fx"] * 1.01))
        # The estimated lens is off centre and its pixels are not quite square: match both, or frame 1 shows a bare strip.
        cam.data.shift_x = (c["width"] / 2 - c["cx"]) / c["width"]
        cam.data.shift_y = (c["cy"] - c["height"] / 2) / c["width"]
        square = c["fy"] / c["fx"]
        r.pixel_aspect_x, r.pixel_aspect_y = max(1, square), max(1, 1 / square)
    print("LENS", round(math.degrees(cam.data.angle), 1), "degrees across; the picture", round(math.degrees(math.atan(c["cx"] / c["fx"]) + math.atan((c["width"] - c["cx"]) / c["fx"])), 1))
    cam.data.clip_start, cam.data.clip_end = 0.01, c["far"] * 4
    for f in range(1, 73):
        cam.location, turn = path(move, amount, smooth(f), c["medianDepth"])
        cam.rotation_euler = (math.pi / 2, 0, turn)
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
    r.filepath = f"{out}/f"
    bpy.ops.render.render(animation=True)
    marks()


views() if mode == "views" else moved(mode)
