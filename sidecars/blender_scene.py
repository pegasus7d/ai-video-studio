# SPDX-License-Identifier: GPL-3.0-or-later
#
# Runs INSIDE Blender (it calls bpy), so this one file is GPL-3.0-or-later. It imports
# nothing from the studio and the studio imports nothing from it: a job file in, PNG
# frames out (ADR 0033, sidecars/NOTICE.md).
#
#   Blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
#     --python sidecars/blender_scene.py -- job.json
#
# Job: asset (an .fbx/.glb path, or "builtin:bird"), action, camera, light, frames, size,
# scale, yaw (degrees that turn the animal to face +X, the right of the frame), colours
# (material name -> "#rrggbb"), grounded (draw a shadow on the ground), samples, outDir. Frames land in outDir as 0000.png ..., RGBA on a transparent film.
import json
import math
import sys

import bpy
from mathutils import Matrix, Vector

# Where the camera stands, seen from an animal facing +X.
CAMERAS = {"side": (0.0, -1.0, 0.12), "three-quarter": (0.62, -0.78, 0.3), "low": (0.35, -0.85, -0.4)}
# "<time>-<tone>": sun strength, world strength; and the colour of both.
TIMES = {"day": (2.4, 0.5), "dusk": (1.6, 0.32), "night": (0.7, 0.14)}
TONES = {"warm": (1.0, 0.78, 0.58), "neutral": (1.0, 0.98, 0.95), "cool": (0.72, 0.84, 1.0)}


def builtin_bird():
    """A bird from primitives, so the tests render with nothing downloaded: a 24-frame flap."""
    mat = bpy.data.materials.new("bird")
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.35, 0.2, 0.1, 1)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1)
    body = bpy.context.object
    body.scale = (1.4, 0.45, 0.45)
    body.data.materials.append(mat)
    for side in (-1, 1):
        mesh = bpy.data.meshes.new("wing")
        mesh.from_pydata([(-0.5, 0, 0), (0.6, 0, 0), (0.2, side * 2.4, 0), (-0.5, side * 2.0, 0)], [], [(0, 1, 2, 3)])
        wing = bpy.data.objects.new("wing", mesh)
        bpy.context.collection.objects.link(wing)
        mesh.materials.append(mat)
        for frame, up in ((1, 0.7), (13, -0.5), (25, 0.7)):
            wing.rotation_euler = (side * up, 0, 0)
            wing.keyframe_insert("rotation_euler", frame=frame)
    return 1.0, 25.0


def load(job):
    """The asset with its action playing; the action's first and last frame."""
    path = job["asset"]
    if path == "builtin:bird":
        return builtin_bird()
    if path.lower().endswith(".fbx"):
        bpy.ops.wm.fbx_import(filepath=path)
    elif path.lower().endswith((".glb", ".gltf")):
        bpy.ops.import_scene.gltf(filepath=path)
    else:
        raise SystemExit(f"cannot load {path}: .fbx, .glb or .gltf only")
    action = bpy.data.actions.get(job["action"])
    if action is None:
        raise SystemExit(f"no action named {job['action']} in {path}; it has {sorted(a.name for a in bpy.data.actions)}")
    for obj in [o for o in bpy.data.objects if o.type == "ARMATURE"]:
        obj.animation_data_create()
        for track in list(obj.animation_data.nla_tracks):
            obj.animation_data.nla_tracks.remove(track)
        obj.animation_data.action = action
        if action.slots:
            obj.animation_data.action_slot = action.slots[0]
    return tuple(action.frame_range)


def paint(colours):
    """Colours for an asset that ships none (its materials are named but white)."""
    def linear(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    for name, hexed in colours.items():
        mat = bpy.data.materials.get(name)
        if mat is None:
            raise SystemExit(f"no material named {name}; it has {sorted(m.name for m in bpy.data.materials)}")
        rgb = [linear(int(hexed[i : i + 2], 16) / 255) for i in (1, 3, 5)]
        mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1)


def shadow_ground(centre, z, size, lit_level, shade_level):
    """A plane that shows only its shadow. EEVEE draws `is_shadow_catcher` as opaque white (measured, 5.2.6)."""
    bpy.ops.mesh.primitive_plane_add(size=size, location=(centre.x, centre.y, z))
    mat = bpy.data.materials.new("shadow")
    mat.use_nodes = True
    mat.surface_render_method = "BLENDED"
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    lit = nodes.new("ShaderNodeBsdfDiffuse")
    lit.inputs["Color"].default_value = (1, 1, 1, 1)
    level = nodes.new("ShaderNodeShaderToRGB")
    # Fully lit is clear; where only the sky reaches is 55 % black.
    ramp = nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = shade_level, lit_level * 0.95
    ramp.inputs["To Min"].default_value, ramp.inputs["To Max"].default_value = 0.55, 0.0
    clear, black = nodes.new("ShaderNodeBsdfTransparent"), nodes.new("ShaderNodeEmission")
    black.inputs["Color"].default_value = (0, 0, 0, 1)
    mix, out = nodes.new("ShaderNodeMixShader"), nodes.new("ShaderNodeOutputMaterial")
    links.new(lit.outputs[0], level.inputs[0])
    links.new(level.outputs[0], ramp.inputs["Value"])
    links.new(ramp.outputs[0], mix.inputs[0])
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(black.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs[0])
    bpy.context.object.data.materials.append(mat)


def vertices(scene):
    """Every mesh vertex in world space, as the current frame poses it."""
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in [o for o in scene.objects if o.type == "MESH"]:
        ev = obj.evaluated_get(deps)
        mesh = ev.to_mesh()
        for v in mesh.vertices:
            yield ev.matrix_world @ v.co
        ev.to_mesh_clear()


def main(job):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    start, end = load(job)
    paint(job["colours"])
    bpy.context.view_layer.update()
    # The clip's last frame is its first again, so N frames are spread over [start, end).
    times = [start + i * (end - start) / job["frames"] for i in range(job["frames"])]

    def at(t):
        scene.frame_set(int(t), subframe=t - int(t))

    pivot = bpy.data.objects.new("pivot", None)
    scene.collection.objects.link(pivot)
    for obj in [o for o in scene.objects if o.parent is None and o is not pivot]:
        world = obj.matrix_world.copy()
        obj.parent = pivot
        obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.matrix_world = world
    pivot.rotation_euler = (0, 0, math.radians(job["yaw"]))

    points = []
    for t in times[:: max(1, len(times) // 8)]:
        at(t)
        points += list(vertices(scene))
    if not points:
        raise SystemExit(f"{job['asset']} has no mesh")
    lo = Vector([min(p[i] for p in points) for i in range(3)])
    hi = Vector([max(p[i] for p in points) for i in range(3)])
    centre, reach = (lo + hi) / 2, (hi - lo).length

    # The camera frames the whole clip, so no wing leaves the square at any frame.
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = centre + Vector(CAMERAS[job["camera"]]).normalized() * reach * 3
    cam.rotation_euler = (centre - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    half = max(max(abs(q.x), abs(q.y)) / -q.z for q in (inv @ p for p in points))
    cam.data.lens_unit = "FOV"
    cam.data.angle = 2 * math.atan(half * 1.05 / job["scale"])
    cam.data.clip_end = reach * 10

    time, tone = job["light"].split("-")
    sun_power, sky_power = TIMES[time]
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color, sun.data.angle = sun_power, TONES[tone], 0.1
    sun.rotation_euler = (math.radians(42), math.radians(-18), math.radians(20))
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    sky = world.node_tree.nodes.get("Background") or world.node_tree.nodes.new("ShaderNodeBackground")
    sky.inputs[0].default_value, sky.inputs[1].default_value = (*TONES[tone], 1), sky_power
    scene.world = world

    if job["grounded"]:
        # What white ground returns: the sky everywhere, plus the sun at its angle.
        down = abs((sun.rotation_euler.to_matrix() @ Vector((0, 0, -1))).z)
        shadow_ground(centre, lo.z, reach * 20, sky_power + sun_power * down / math.pi, sky_power)

    r = scene.render
    r.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = job["samples"]
    r.resolution_x = r.resolution_y = job["size"]
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA"
    r.image_settings.compression = 15
    scene.view_settings.view_transform = "Standard"
    for i, t in enumerate(times):
        at(t)
        r.filepath = f"{job['outDir']}/{i:04d}.png"
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
        main(json.load(f))
