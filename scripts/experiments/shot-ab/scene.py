# SPDX-License-Identifier: GPL-3.0-or-later
#
# The shot test's scenes, inside Blender: one job file in, full-frame PNGs out.
#   Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scene.py -- job.json
# Unlike sidecars/blender_scene.py (one animal in a square, laid over by ffmpeg), the plate
# is a card in the scene, so the bird can shade it and the camera can move.
#
# World: the camera looks along +Y, X is right, Z is up; 10 units fill the frame's height at y = 0.
# The bird is `length` units long and faces +X before it is turned.
import json
import math
import os
import random
import sys
import types

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils import noise as perlin

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "../../../sidecars")]
from blender_scene import load, paint, vertices  # noqa: E402
from moves import arc, ease, keys, lerp, noise  # noqa: E402

FPS, CAM_Y, WALL_Y, FAR_Y = 30, -14.0, 2.5, 40.0
FOV = 2 * math.atan(5 / 14)
RIGHT, LEFT = [f"Bone.{i:03d}" for i in range(7, 12)], [f"Bone.{i:03d}" for i in range(12, 17)]
LEFT = LEFT[:4]  # the pack's left wing has one bone fewer
NECK, HEAD, TAIL, HIPS = "Bone.002", "Bone.003", "Bone.004", ("Bone.016", "Bone.020")


def linear(hexed):
    c = [int(hexed[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], 1)


def matte(name, hexed):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    p = mat.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value, p.inputs["Roughness"].default_value = linear(hexed), 0.9
    return mat


# ---- the bird -------------------------------------------------------------------------
class Bird:
    """The pack's eagle, posed bone by bone: the clip's pose at any time, plus turns about the rest pose's own axes."""

    def __init__(self, job):
        self.start, self.end = load({"asset": job["asset"], "action": job["action"]})
        paint(job["colours"])
        self.arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        self.root = bpy.data.objects.new("bird", None)
        bpy.context.scene.collection.objects.link(self.root)
        self.arm.parent = self.root
        self.root.rotation_mode = "QUATERNION"
        self.clip = []
        for f in range(int(self.start), int(self.end) + 1):
            bpy.context.scene.frame_set(f)
            self.clip.append({b.name: b.matrix_basis.to_quaternion() for b in self.arm.pose.bones})
        self.arm.animation_data_clear()
        # Its body's middle on the root, its beak on +X. After the clip is read: the clip moves the rig too.
        self.arm.matrix_world = Matrix.Rotation(math.radians(-90), 4, "Z") @ Matrix.Translation((0, 0.9, 0))
        self.last = None
        for b in self.arm.pose.bones:
            b.rotation_mode = "QUATERNION"
        # The flight clip moves the wings; the beak, tail and legs keep the scale they came with.
        self.unit = job["length"] / 5.14

    def flap(self, seconds, speed=1.0, amount=1.0):
        """The clip's pose at that time (24 fps in the file), blended towards the rest pose."""
        n = len(self.clip) - 1
        t = (seconds * 24 * speed) % n
        a, b = self.clip[int(t)], self.clip[int(t) + 1]
        return {k: Quaternion().slerp(a[k].slerp(b[k], t % 1), amount) for k in a}

    def turn(self, pose, bone, axis, degrees):
        """Turn a bone about an axis of the rest pose: X out of the right wing, Y ahead, Z up."""
        rest = self.arm.data.bones[bone].matrix_local.to_quaternion()
        pose[bone] = rest.inverted() @ Quaternion(axis, math.radians(degrees)) @ rest @ pose[bone]

    def wings(self, pose, axis, degrees, bones=(0,)):
        """The same turn on both wings, mirrored."""
        for i in bones:
            self.turn(pose, RIGHT[i], axis, degrees)
            if i < len(LEFT):
                self.turn(pose, LEFT[i], axis, degrees if axis == (1, 0, 0) else -degrees)

    def key(self, frame, pose, at, euler, size=1.0, bones=None):
        """Everything at one frame. euler: roll (about the beak's line), pitch (beak up is positive), yaw, degrees."""
        roll, pitch, yaw = (math.radians(x) for x in euler)
        q = Euler((roll, -pitch, yaw), "XYZ").to_quaternion()
        if self.last is not None:
            q.make_compatible(self.last)
        self.last = q
        self.root.location, self.root.rotation_quaternion = at, q
        self.root.scale = (self.unit * size,) * 3
        for path in ("location", "rotation_quaternion", "scale"):
            self.root.keyframe_insert(path, frame=frame)
        for b in self.arm.pose.bones:
            b.rotation_quaternion = pose[b.name]
            b.scale = (bones or {}).get(b.name, (1, 1, 1))
            b.keyframe_insert("rotation_quaternion", frame=frame)
            b.keyframe_insert("scale", frame=frame)


def folded(bird, shuffle=0.0):
    """Wings along the back like a roof: swept back, leading edge down, and drawn in.
    The rig has no folded wing and one skin per wing, so its length is taken up by bone scale."""
    pose = {b.name: Quaternion() for b in bird.arm.pose.bones}
    bird.wings(pose, (0, 0, 1), -76 + shuffle * 8)
    for side, sign in ((RIGHT, 1), (LEFT, -1)):
        bird.turn(pose, side[0], (0, 1, 0), sign * (52 - shuffle * 10))
    scale = {side[0]: (0.8, 0.5, 0.8) for side in (RIGHT, LEFT)}
    return pose, scale


# ---- the set --------------------------------------------------------------------------
def card(job, y, over, camera, sun):
    """The plate as a lit card. Where `wall` (polygons, shares of the plate) says there is rock,
    what stands between it and the sun darkens it."""
    size = 2 * math.tan(FOV / 2) * (y - CAM_Y) * over
    bpy.ops.mesh.primitive_plane_add(size=1)
    obj = bpy.context.object
    obj.scale = (size * 9 / 16, size, 1)
    ahead = camera[1] - camera[0]
    obj.rotation_euler = (-ahead).to_track_quat("Z", "Y").to_euler()
    obj.location = camera[0] + ahead.normalized() * (y - CAM_Y)
    obj.visible_shadow = False
    mat = bpy.data.materials.new("plate")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    tex, glow, out = (nodes.new(f"ShaderNode{n}") for n in ("TexImage", "Emission", "OutputMaterial"))
    tex.image, tex.extension = bpy.data.images.load(job["plate"]), "EXTEND"
    links.new(glow.outputs[0], out.inputs[0])
    if not job.get("mask"):
        links.new(tex.outputs[0], glow.inputs[0])
    else:
        lit, level, ramp, mul = (nodes.new(f"ShaderNode{n}") for n in ("BsdfDiffuse", "ShaderToRGB", "MapRange", "Mix"))
        lit.inputs["Color"].default_value = (1, 1, 1, 1)
        normal = obj.rotation_euler.to_matrix() @ Vector((0, 0, 1))
        grey = {k: sum(w * c for w, c in zip((0.2126, 0.7152, 0.0722), linear(job[k]))) for k in ("sunColour", "skyColour")}
        dark = job["sky"] * grey["skyColour"]
        full = dark + job["sun"] * grey["sunColour"] * max(0.05, normal.dot(-sun)) / math.pi
        ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = dark, full * 0.95
        ramp.inputs["To Min"].default_value, ramp.inputs["To Max"].default_value = job["shade"], 1.0
        rock = nodes.new("ShaderNodeTexImage")
        rock.image = bpy.data.images.load(job["mask"])
        rock.image.colorspace_settings.name = "Non-Color"
        mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
        links.new(rock.outputs[0], mul.inputs["Factor"])
        links.new(lit.outputs[0], level.inputs[0])
        links.new(level.outputs[0], ramp.inputs["Value"])
        links.new(tex.outputs[0], mul.inputs[6])
        links.new(ramp.outputs[0], mul.inputs[7])
        links.new(mul.outputs[2], glow.inputs[0])
    obj.data.materials.append(mat)
    return obj


def rock(at, size, seed, colours, detail=4, rough=0.35):
    """A faceted boulder; stretched in Z it is a cliff."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1)
    obj = bpy.context.object
    for m in colours:
        obj.data.materials.append(m)
    s = Vector(size)
    for v in obj.data.vertices:
        # A squarer block than a ball, then broken up in world units so a tall one is not smeared.
        c = v.co.normalized()
        c = Vector([math.copysign(abs(x) ** 0.6, x) for x in c])
        p = Vector(a * b for a, b in zip(c, s))
        step = 0.9 / max(0.6, min(s))
        n = perlin.noise_vector(p * step + Vector((seed * 7.3, 0, 0)))
        n += perlin.noise_vector(p * step * 2.7 + Vector((0, seed * 3.1, 0))) * 0.45
        v.co = p + n * rough * min(s)
    rnd = random.Random(seed)
    for poly in obj.data.polygons:
        poly.use_smooth, poly.material_index = False, rnd.randrange(len(colours))
    obj.location = at
    return obj


def nest(at, radius, seed, colours):
    """Twigs laid round a ring, each a little off it, over a bed of straw. One mesh."""
    rnd = random.Random(seed)
    verts, faces, slots = [], [], []
    for i in range(420):
        a, level = rnd.uniform(0, 2 * math.pi), rnd.random()
        r = radius * (0.8 + 0.22 * level + rnd.uniform(-0.08, 0.08))
        mid = Vector((math.cos(a) * r, math.sin(a) * r, radius * (0.42 * level - 0.2 + rnd.uniform(-0.04, 0.04))))
        along = Vector((-math.sin(a), math.cos(a), 0))
        along = (along + Vector((rnd.gauss(0, 0.28), rnd.gauss(0, 0.28), rnd.gauss(0, 0.16)))).normalized()
        half, thick = radius * rnd.uniform(0.22, 0.5), radius * rnd.uniform(0.014, 0.034)
        side = along.cross(Vector((0, 0, 1))).normalized()
        up = side.cross(along)
        base = len(verts)
        for end in (-1, 1):
            for k in range(5):
                t = 2 * math.pi * k / 5
                w = thick * (1 if end < 0 else 0.55)
                # Bent to the ring, so an end does not stick straight out of it.
                bend = Vector((math.cos(a), math.sin(a), 0)) * (-half * half / (2 * r))
                verts.append(mid + along * half * end + bend + (side * math.cos(t) + up * math.sin(t)) * w)
        for k in range(5):
            faces.append((base + k, base + (k + 1) % 5, base + 5 + (k + 1) % 5, base + 5 + k))
            slots.append(i % len(colours))
        faces.append(tuple(base + 5 + k for k in range(5)))
        slots.append(i % len(colours))
    mesh = bpy.data.meshes.new("nest")
    mesh.from_pydata(verts, [], faces)
    for m in colours:
        mesh.materials.append(m)
    mesh.polygons.foreach_set("material_index", slots)
    obj = bpy.data.objects.new("nest", mesh)
    obj.location = at
    bpy.context.scene.collection.objects.link(obj)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=8, radius=1, location=Vector(at) - Vector((0, 0, radius * 0.2)))
    bed = bpy.context.object
    bed.scale = (radius * 0.86, radius * 0.86, radius * 0.16)
    bed.data.materials.append(colours[0])
    return obj


# ---- the shots: each returns what to key at a frame -------------------------------------
def still_camera(u, t):
    return (0, CAM_Y, 0), (0, 0, 0)


def flying(bird, job):
    """Arm B: today's clip, on an eased arc, rolled a little into it."""
    p, q, r = (tuple(x) for x in job["path"])

    def pose(u, t):
        k = lerp(u, ease(u), 0.7)
        x, y, z = arc(p, q, r, k)
        roll, pitch, yaw = job["turn"]
        return bird.flap(t), (x, y, z), (roll + 10 * math.sin(math.pi * u), pitch + job["tilt"] * (u - 0.5), yaw), 1.0, None

    return pose, still_camera


def resting(bird, job):
    """Arm C, rest: the chick in its nest looks out, looks down at the drop, and draws in. The camera pushes in."""
    rocks, twigs = ([matte(f"{n}{i}", c) for i, c in enumerate(job[n])] for n in ("rock", "twig"))
    rock((-1.6, 1.2, -5.6), (3.6, 2.6, 3.2), 3, rocks)
    nest((0, 0, -2.0), 1.75, 5, twigs)

    def pose(u, t):
        shiver = keys(u, [(0, 0), (0.55, 0), (0.66, 1), (0.8, 0.15), (1, 0)])
        p, scale = folded(bird, shiver + 0.06 * math.sin(t * 2.4))
        look = keys(u, [(0, -8), (0.12, -8), (0.24, 34), (0.44, 34), (0.56, -26), (0.78, -26), (0.9, 6), (1, 6)])
        down = keys(u, [(0, 0), (0.44, 0), (0.58, 24), (0.76, 24), (0.9, 0), (1, 0)])
        # The body sits up; the neck bends forward again so the beak is level.
        bird.turn(p, NECK, (1, 0, 0), -20 - down * 0.5)
        bird.turn(p, HEAD, (1, 0, 0), -26 - down * 0.5 + 1.5 * noise(t, 2))
        bird.turn(p, HEAD, (0, 0, 1), look)
        bird.turn(p, TAIL, (1, 0, 0), 18)
        breath = 1 + 0.012 * math.sin(t * 5)
        scale.update({HEAD: (1.35, 0.95, 1.35), TAIL: (0.75,) * 3})   # a chick: big head, short tail
        return p, (-0.05, 0.1, -1.85 - 0.06 * shiver), (0, 54 - down * 0.35, -38 + 2 * noise(t * 0.5, 4)), breath, scale

    def camera(u, t):
        k = ease(u, -0.15, 1.1)
        return lerp((-0.5, CAM_Y, 1.9), (0.35, -9.6, 0.9), k), lerp((0, 0, -1.3), (0.1, 0, -1.15), k)

    return pose, camera


def falling(bird, job):
    """Arm C, fall: off the ledge, tumbling, wings beating out of step. The camera drops after it, late."""
    rocks, twigs = ([matte(f"{n}{i}", c) for i, c in enumerate(job[n])] for n in ("rock", "twig"))
    # A cliff is boulders stacked: one ball stretched that far smears its facets.
    for i in range(6):
        rock((-4.1 + 0.35 * math.sin(i * 2.3), 1.9 + 0.4 * math.cos(i * 1.7), 0.2 - i * 2.5), (2.6, 2.2, 2.5), 4 + i, rocks, rough=0.28)
    rock((-1.9, -1.5, -5.6), (1.9, 0.9, 1.0), 11, rocks)
    nest((-2.7, 0.6, 3.0), 1.35, 5, twigs)

    def drop(u):
        return 2.7 - 12.2 * (0.35 * u + 0.65 * u * u)

    def pose(u, t):
        p = bird.flap(t + 0.3, 2.1, 0.9)
        for side, seed in ((RIGHT, 1), (LEFT, 6)):
            bird.turn(p, side[0], (0, 1, 0), 26 * noise(t * 1.6, seed))
            bird.turn(p, side[1], (0, 0, 1), 22 * noise(t * 1.9, seed + 2))
        bird.turn(p, HEAD, (0, 0, 1), 22 * noise(t * 1.5, 9))
        x = lerp(-1.5, 0.35, ease(u, 0, 0.7)) + 0.25 * noise(t * 1.4, 3) * ease(u, 0, 0.3)
        turn = (25 + 105 * ease(u, 0.05, 1.0) + 14 * noise(t * 1.8, 5), -10 - 75 * ease(u, 0, 0.5) + 40 * ease(u, 0.55, 1), -20 + 70 * u)
        return p, (x, 0, drop(u)), turn, 1.0, {HEAD: (1.2,) * 3}

    def camera(u, t):
        z = lerp(1.6, drop(max(0, u - 0.1)), ease(u, 0, 0.45))
        shake = 0.05 * ease(u, 0.2, 0.6)
        return (0.25 + shake * noise(t * 3, 1), CAM_Y + 1.5, z + 1.4 + shake * noise(t * 3, 2)), (-0.2, 0, z - 0.2)

    return pose, camera


def soaring(bird, job):
    """Arm C, soar: from behind the crag, two strokes, then a held glide that banks round towards us. The camera rises with it."""
    rocks = [matte(f"rock{i}", c) for i, c in enumerate(job["rock"])]
    rock((-3.4, -2.2, -6.4), (2.3, 1.6, 4.6), 6, rocks)

    def path(u):
        return arc((-3.6, 3.5, -3.4), (0.6, 3.0, -2.2), (0.35, -2.4, 1.6), lerp(u, ease(u), 0.35))

    def pose(u, t):
        glide = ease(u, 0.3, 0.6)
        p = bird.flap(t + 0.1, 1.15, 1 - glide)
        # Held: a shallow V, tips up, with the small corrections a gliding bird makes.
        bird.wings(p, (0, 1, 0), (-9 + 2 * noise(t, 1)) * glide)
        bird.wings(p, (0, 1, 0), -5 * glide, (2, 3))
        bird.wings(p, (0, 0, 1), -7 * glide)
        bank = keys(u, [(0, -30), (0.25, -26), (0.7, -38), (1, -22)])
        bird.turn(p, HEAD, (0, 1, 0), -bank * 0.5)
        return p, path(u), (bank, lerp(16, 9, u), lerp(8, -42, ease(u, 0.15, 0.95))), 1.0, None

    def camera(u, t):
        x, _, z = path(max(0, u - 0.06))
        k = ease(u)
        return (0.35 * x, CAM_Y, lerp(-2.6, 0.2, k)), (0.45 * x, 0, lerp(-1.5, 1.0, k))

    return pose, camera


SHOTS = {"fly": flying, "rest": resting, "fall": falling, "soar": soaring}


def depth_pass(scene, plate, times):
    """Every surface drawn as its nearness: 1/z, white at the nearest point the shot shows, black at the plate."""
    cam, aspect = scene.camera, scene.render.resolution_x / scene.render.resolution_y
    half, near = math.tan(FOV / 2), math.inf
    plate.hide_render = True   # the world behind it is black, which is where it stands
    set_up = [o for o in scene.objects if o is not plate and o.type == "MESH"]
    for t in times[::4]:
        scene.frame_set(int(t), subframe=t % 1)
        inv = cam.matrix_world.inverted()
        for q in (inv @ p for p in vertices(types.SimpleNamespace(objects=set_up))):
            if q.z < 0 and abs(q.y) < half * -q.z and abs(q.x) < half * aspect * -q.z:
                near = min(near, -q.z)
    mat = bpy.data.materials.new("depth")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    z, inverse, ramp, glow, out = (nodes.new(f"ShaderNode{n}") for n in ("CameraData", "Math", "MapRange", "Emission", "OutputMaterial"))
    inverse.operation, inverse.inputs[0].default_value = "DIVIDE", 1
    ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = 1 / (FAR_Y - CAM_Y), 1 / near
    links.new(z.outputs["View Z Depth"], inverse.inputs[1])
    links.new(inverse.outputs[0], ramp.inputs["Value"])
    links.new(ramp.outputs[0], glow.inputs["Color"])
    links.new(glow.outputs[0], out.inputs[0])
    bpy.context.view_layer.material_override = mat
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0
    scene.render.use_motion_blur = scene.eevee.use_raytracing = False
    scene.view_settings.view_transform = "Raw"


def main(job):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bird = Bird(job)
    pose, camera = SHOTS[job["move"]](bird, job)
    n = job["frames"]
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.sensor_fit, cam.data.clip_end = "VERTICAL", 200
    cam.data.lens_unit, cam.data.angle = "FOV", FOV
    cam.rotation_mode = "QUATERNION"
    last = None
    # One frame past each end, so the first and last have motion to blur.
    for f in range(-1, n + 1):
        u, t = f / (n - 1), f / FPS
        bird.key(f, *pose(u, t))
        at, to = (Vector(v) for v in camera(u, t))
        q = (to - at).to_track_quat("-Z", "Y")
        if last is not None:
            q.make_compatible(last)
        last = q
        cam.location, cam.rotation_quaternion = at, q
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_quaternion", frame=f)

    ray = Vector(job["ray"]).normalized()   # the way the sun's light travels
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color, sun.data.angle = job["sun"], linear(job["sunColour"])[:3], math.radians(3)
    sun.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    sky = world.node_tree.nodes.get("Background") or world.node_tree.nodes.new("ShaderNodeBackground")
    sky.inputs[0].default_value, sky.inputs[1].default_value = linear(job["skyColour"]), job["sky"]
    scene.world = world
    # The card faces where the camera is half-way, so a move has the least to overrun on either side.
    at, to = (Vector(v) for v in camera(job.get("cardAt", 0.5), 0))
    plate = card(job, WALL_Y if job.get("mask") else FAR_Y, job["over"], (at, to), ray)

    r = scene.render
    r.engine, r.fps = "BLENDER_EEVEE", FPS
    scene.eevee.taa_render_samples = job["samples"]
    r.use_motion_blur, r.motion_blur_shutter = True, 0.5
    scene.eevee.motion_blur_steps = job["blurSteps"]
    scene.eevee.use_raytracing = job["move"] != "fly"
    r.resolution_x, r.resolution_y, r.resolution_percentage = *job.get("size", (1080, 1920)), job["percent"]
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.compression = "PNG", "RGB", 15
    scene.view_settings.view_transform = "Standard"
    # `times`: moments between whole frames, numbered from 0, for a clip at another rate.
    moments = list(enumerate(job["times"])) if job.get("times") else [(f, f) for f in job.get("only") or range(n)]
    if job.get("depth"):
        depth_pass(scene, plate, [t for _, t in moments])
    for name, t in moments:
        scene.frame_set(int(t), subframe=t % 1)
        r.filepath = f"{job['outDir']}/{name:04d}.png"
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
        main(json.load(f))
