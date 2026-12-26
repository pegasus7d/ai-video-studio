# SPDX-License-Identifier: GPL-3.0-or-later
#
# A whole shot in 3D, inside Blender: a scanned place, a photographed sky, one textured bird.
#   Blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python sidecars/blender_world.py -- job.json
#
# World: metres; the camera looks along +Y, X is right, Z is up. The perch is the origin.
# What stands where, the light and the bird's rig are data in the job; the actions are the ACTS below.
import json
import math
import os
import random
import sys
import time

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blender_moves import arc, ease, keys, lerp, noise  # noqa: E402

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def spin(axis, degrees):
    return Quaternion(axis, math.radians(degrees))


def frame_of(along, across):
    """A rotation from two directions: `along` exactly, `across` made square to it."""
    a = Vector(along).normalized()
    b = Vector(across)
    b = (b - a * b.dot(a)).normalized()
    return Matrix((a, b, a.cross(b))).transposed().to_quaternion()


# ---- the bird -------------------------------------------------------------------------
class Bird:
    """A rigged bird. A pose is a turn per bone, seen from outside (X ahead, Y its left, Z up, against
    the file's rest pose); a bone not named follows its parent."""

    def __init__(self, spec):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=spec["file"])
        mine = [o for o in bpy.data.objects if o not in before]
        self.arm = next(o for o in mine if o.type == "ARMATURE")
        self.rig = r = spec["rig"]
        clip = bpy.data.actions[spec["clip"]]
        self.mesh = next(o for o in mine if o.type == "MESH" and o.find_armature() is self.arm)
        for o in [o for o in mine if o not in (self.arm, self.mesh)]:
            if o.type == "MESH":
                bpy.data.objects.remove(o)
        self.arm.animation_data_clear()
        self.arm.animation_data_create().action = clip
        self.arm.animation_data.action_slot = clip.slots[0]
        self.clip = []
        for f in range(int(clip.frame_range[0]), int(clip.frame_range[1]) + 1):
            bpy.context.scene.frame_set(f)
            self.clip.append({b.name: b.matrix_basis.to_quaternion() for b in self.arm.pose.bones})
        self.arm.animation_data_clear()
        # Canonical: beak on +X, metres, its middle on the root.
        bpy.context.view_layer.update()
        world = self.arm.matrix_world.copy()
        self.root = bpy.data.objects.new("bird", None)
        bpy.context.scene.collection.objects.link(self.root)
        k = spec["length"] / spec["units"]
        fit = Matrix.Rotation(math.radians(spec["yaw"]), 4, "Z") @ Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(spec["middle"]))
        self.arm.parent = self.root
        self.arm.matrix_parent_inverse = Matrix.Identity(4)
        self.arm.matrix_basis = fit @ world
        self.root.rotation_mode = "QUATERNION"
        self.bones = list(self.arm.pose.bones)   # parents come before children
        turn = (fit @ world).to_quaternion()
        self.rest = {b.name: turn @ b.bone.matrix_local.to_quaternion() for b in self.bones}
        for b in self.bones:
            b.rotation_mode, b.rotation_quaternion, b.scale = "QUATERNION", Quaternion(), (1, 1, 1)
        self.last = None
        self.left, self.right, self.legs = r["left"], r["right"], r["legs"]
        self.neck, self.head, self.tail = r["neck"], r["head"], r["tail"]
        at = {b.name: (fit @ world @ b.bone.head_local, fit @ world @ b.bone.tail_local) for b in self.bones}
        self.span = {side: (at[bones[-1]][1] - at[bones[0]][0]).normalized() for side, bones in ((1, self.left), (-1, self.right))}
        self.mark()
        sub = self.mesh.modifiers.new("smooth", "SUBSURF")
        sub.levels = sub.render_levels = 1
        for p in self.mesh.data.polygons:
            p.use_smooth = True

    def mark(self):
        """Which end is the head, for the depth picture: there a fanned tail over drawn-up legs is a better head than the
        head is, and a repaint flew the bird backwards. The head goes white, the tail and legs fade into the sky."""
        groups = {g.name: g.index for g in self.mesh.vertex_groups}
        verts = self.mesh.data.vertices
        def of(v, *bones):
            return sum(g.weight for g in v.groups if g.group in {groups[b] for b in bones if b in groups})
        def middle(bone):
            mine = [v.co for v in verts if of(v, bone) > 0.5]
            return sum(mine, Vector()) / len(mine)
        back = middle(self.tail) - middle(self.head)
        along = [v.co.dot(back) for v in verts if of(v, self.tail) > 0.5]
        lo, hi = min(along), max(along)
        legs = [b for leg in self.legs for b in leg]
        mark = self.mesh.data.attributes.new("mark", "FLOAT", "POINT").data
        for v in verts:
            tail = of(v, self.tail) * ease((v.co.dot(back) - lo) / (hi - lo), 0.3, 0.8)
            mark[v.index].value = 0.8 * of(v, self.head, self.neck) - 0.8 * min(1, tail + of(v, *legs))

    def flap(self, seconds, speed=1.0, amount=1.0):
        """The flight clip at that time, as pose turns."""
        n = len(self.clip) - 1
        t = (seconds * 24 * speed) % n
        a, b = self.clip[int(t)], self.clip[int(t) + 1]
        turns = {}
        for bone in self.bones:
            q = Quaternion().slerp(a[bone.name].slerp(b[bone.name], t % 1), amount)
            rest = self.rest[bone.name]
            up = turns[bone.parent.name] if bone.parent else Quaternion()
            turns[bone.name] = up @ rest @ q @ rest.inverted()
        return turns

    def apply(self, turns, scale=None):
        """Outside turns to each bone's own; returns what was set, for keying."""
        full = {}
        for b in self.bones:
            up = full[b.parent.name] if b.parent else Quaternion()
            full[b.name] = turns.get(b.name, up)
            rest = self.rest[b.name]
            b.rotation_quaternion = rest.inverted() @ up.inverted() @ full[b.name] @ rest
            b.scale = (scale or {}).get(b.name, (1, 1, 1))

    def key(self, frame, turns, at, q, scale=None, feet=None):
        """Everything at one frame. `feet`: a point the feet stay on, whatever the body does."""
        if self.last is not None:
            q.make_compatible(self.last)
        self.last = q
        self.apply(turns, scale)
        self.root.rotation_quaternion, self.root.location = q, at
        if feet is not None:
            bpy.context.view_layer.update()
            under = sum(((self.arm.matrix_world @ self.arm.pose.bones[leg[-1]].tail) for leg in self.legs), Vector()) / len(self.legs)
            self.root.location += Vector(feet) - under
        for path in ("location", "rotation_quaternion"):
            self.root.keyframe_insert(path, frame=frame)
        for b in self.bones:
            b.keyframe_insert("rotation_quaternion", frame=frame)
            b.keyframe_insert("scale", frame=frame)


class Scanned:
    """A museum scan: one still pose, real feathers. Two bones are put into it, body and head, with the
    neck's skin shared between them, so it can look about."""

    def __init__(self, spec):
        meshes = imported(spec["file"])
        toned(meshes, *spec["tone"])
        fit = Matrix.Rotation(math.radians(spec["yaw"]), 4, "Z") @ Matrix.Scale(spec.get("size", 1), 4) @ Matrix.Translation(-Vector(spec["middle"]))
        data = bpy.data.armatures.new("bird")
        self.root = self.arm = bpy.data.objects.new("bird", data)
        bpy.context.scene.collection.objects.link(self.arm)
        bpy.context.view_layer.objects.active = self.arm
        bpy.ops.object.mode_set(mode="EDIT")
        neck, crown = Vector(spec["neck"]), Vector(spec["crown"])
        for name, a, b in (("body", Vector(), neck), ("head", neck, crown)):
            bone = data.edit_bones.new(name)
            bone.head, bone.tail = a, b
        data.edit_bones["head"].parent = data.edit_bones["body"]
        bpy.ops.object.mode_set(mode="OBJECT")
        axis, (lo, hi) = (crown - neck).normalized(), spec["give"]
        for o in meshes:
            o.data.transform(fit)
            body, head = o.vertex_groups.new(name="body"), o.vertex_groups.new(name="head")
            co = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
            o.data.vertices.foreach_get("co", co)
            u = np.clip(((co.reshape(-1, 3) - np.array(neck)) @ np.array(axis) - lo) / (hi - lo), 0, 1)
            steps = np.round(u * u * (3 - 2 * u) * 32).astype(int)   # in 32 steps: one call a step, not a vertex
            for step in np.unique(steps):
                where = np.flatnonzero(steps == step).tolist()
                if step > 0:
                    head.add(where, step / 32, "REPLACE")
                if step < 32:
                    body.add(where, 1 - step / 32, "REPLACE")
            o.parent = self.arm
            o.modifiers.new("neck", "ARMATURE").object = self.arm
        self.root.rotation_mode = "QUATERNION"
        self.rest = {b.name: b.bone.matrix_local.to_quaternion() for b in self.arm.pose.bones}
        for b in self.arm.pose.bones:
            b.rotation_mode = "QUATERNION"

    def key(self, frame, turns, at, q, scale=None, feet=None):
        self.root.location, self.root.rotation_quaternion = feet, q
        for path in ("location", "rotation_quaternion"):
            self.root.keyframe_insert(path, frame=frame)
        for b in self.arm.pose.bones:
            b.rotation_quaternion = self.rest[b.name].inverted() @ turns.get(b.name, Quaternion()) @ self.rest[b.name]
            b.scale = (scale or {}).get(b.name, (1, 1, 1))
            for path in ("rotation_quaternion", "scale"):
                b.keyframe_insert(path, frame=frame)


# ---- the place ------------------------------------------------------------------------
def imported(file):
    """A scan's meshes, unparented and at the origin."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=file)
    mine = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in mine if o.type == "MESH"]
    for o in meshes:
        world = o.matrix_world.copy()
        o.parent, o.matrix_world = None, world
    for o in [o for o in mine if o not in meshes]:
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    for o in meshes:   # the scan's own offset goes into the mesh, so placing it is one matrix
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    return meshes


def toned(meshes, saturation, value):
    """A scan's colour, calmer: its photo was taken in its own light."""
    for mat in {m for o in meshes for m in o.data.materials}:
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        base = nodes["Principled BSDF"].inputs["Base Color"]
        source, tone = base.links[0].from_socket, nodes.new("ShaderNodeHueSaturation")
        tone.inputs["Saturation"].default_value, tone.inputs["Value"].default_value = saturation, value
        links.new(source, tone.inputs["Color"])
        links.new(tone.outputs[0], base)


def place(library, scans, piece):
    """One piece: `at`, `turn` (degrees about X, Y, Z), `size`; `only` picks one mesh of a set."""
    name = piece["scan"]
    if name not in library:
        library[name] = imported(scans[name])
        if "tone" in piece:
            toned(library[name], *piece["tone"])
        for o in library[name]:
            o.hide_render = True
            o.hide_viewport = True
    made = []
    for i, src in enumerate(library[name]):
        if "only" in piece and i != piece["only"]:
            continue
        o = src.copy()
        o.hide_render = o.hide_viewport = False
        bpy.context.scene.collection.objects.link(o)
        s = piece.get("size", 1)
        mid = Vector()
        if "only" in piece:   # a set is laid out in a row: bring the one to the middle, on its foot
            c = [Vector(v) for v in src.bound_box]
            mid = Vector((sum(v.x for v in c) / 8, sum(v.y for v in c) / 8, min(v.z for v in c)))
        turn = Euler([math.radians(a) for a in piece.get("turn", (0, 0, 0))]).to_matrix().to_4x4()
        o.matrix_world = Matrix.Translation(piece["at"]) @ turn @ Matrix.Scale(s, 4) @ Matrix.Translation(-mid)
        made.append(o)
    return made


def ground(x, y, top=50.0):
    hit, at, *_ = bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x, y, top)), Vector((0, 0, -1)))
    return at if hit else None


def scatter(library, scans, spec):
    """Small things on whatever is under them; none where there is nothing."""
    rnd = random.Random(spec.get("seed", 1))
    spots = []
    x0, y0, x1, y1 = spec["area"]
    for _ in range(spec["count"]):
        at = ground(rnd.uniform(x0, x1), rnd.uniform(y0, y1), spec.get("top", 50.0))
        if at is not None and at.z > spec.get("above", -1e9) and math.hypot(at.x, at.y) > spec.get("clear", 0):
            spots.append(at)
    if spec["scan"] not in library:
        library[spec["scan"]] = imported(scans[spec["scan"]])
        for o in library[spec["scan"]]:
            o.hide_render = o.hide_viewport = True
    for at in spots:
        lo, hi = spec["size"]
        place(library, scans, {"scan": spec["scan"], "only": rnd.randrange(len(library[spec["scan"]])), "at": at - Z * 0.02,
                               "turn": (rnd.uniform(-9, 9), rnd.uniform(-9, 9), rnd.uniform(0, 360)), "size": rnd.uniform(lo, hi)})


def bark(name, dark, light):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    p = nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = 0.85
    where, tex, ramp, bump = (nodes.new(f"ShaderNode{n}") for n in ("TexCoord", "TexNoise", "ValToRGB", "Bump"))
    tex.inputs["Scale"].default_value, tex.inputs["Detail"].default_value = 38, 6
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*dark, 1), (*light, 1)
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.32, 0.68
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.6, 0.004
    links.new(where.outputs["Object"], tex.inputs["Vector"])
    links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    each, shade = nodes.new("ShaderNodeAttribute"), nodes.new("ShaderNodeHueSaturation")
    each.attribute_name = "shade"
    links.new(each.outputs["Fac"], shade.inputs["Value"])
    links.new(ramp.outputs["Color"], shade.inputs["Color"])
    links.new(shade.outputs[0], p.inputs["Base Color"])
    links.new(tex.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], p.inputs["Normal"])
    return mat


def nest(at, radius, seed=5, count=4200):
    """Bent, tapering sticks laid round a bowl, thick ones low and outside, straw inside. One mesh."""
    rnd = random.Random(seed)
    mats = [bark("stick-grey", (0.05, 0.042, 0.034), (0.19, 0.165, 0.135)), bark("stick-brown", (0.03, 0.019, 0.012), (0.13, 0.085, 0.052)),
            bark("straw", (0.12, 0.085, 0.045), (0.33, 0.25, 0.14))]
    verts, faces, slots, shades = [], [], [], []
    for i in range(count):
        straw = i > count * 0.62
        shade = rnd.choice((0.45, 0.7, 0.9, 1.1, 1.5))
        a, level = rnd.uniform(0, 2 * math.pi), rnd.random() ** 0.8
        r = radius * ((0.2 + 0.62 * rnd.random() ** 0.6) if straw else (0.74 + 0.22 * level + rnd.gauss(0, 0.09)))
        rim = max(0.0, r / radius - 0.35)
        z = radius * ((0.05 + 0.42 * rim * rim + rnd.uniform(0, 0.05)) if straw else (0.30 * level - 0.10 + rnd.gauss(0, 0.03)))
        out = Vector((math.cos(a), math.sin(a), 0))
        along = Vector((-out.y, out.x, 0)) + out * rnd.gauss(0, 0.5 if straw else 0.45) + Z * rnd.gauss(0, 0.2)
        along.normalize()
        half = radius * (rnd.uniform(0.10, 0.28) if straw else rnd.uniform(0.22, 0.62))
        thick = radius * (rnd.uniform(0.003, 0.006) if straw else rnd.choice((0.003, 0.004, 0.005, 0.006, 0.008, 0.012)))
        side = along.cross(Z).normalized()
        up = side.cross(along)
        kink = side * rnd.gauss(0, 0.16) * half + up * rnd.gauss(0, 0.12) * half
        base, rings, around = len(verts), 6, 5
        for j in range(rings):
            t = 2 * j / (rings - 1) - 1
            w = thick * (1.0 - 0.32 * (t + 1))
            mid = out * r + Z * z + along * half * t - out * (half * t) ** 2 / (2 * r) + kink * math.sin(2.6 * t + i)
            for k in range(around):
                c = 2 * math.pi * k / around
                verts.append(mid + (side * math.cos(c) + up * math.sin(c)) * w)
                shades.append(shade)
        for j in range(rings - 1):
            for k in range(around):
                n = (k + 1) % around
                faces.append((base + j * around + k, base + j * around + n, base + (j + 1) * around + n, base + (j + 1) * around + k))
                slots.append(2 if straw else i % 2)
    mesh = bpy.data.meshes.new("nest")
    mesh.from_pydata(verts, [], faces)
    for m in mats:
        mesh.materials.append(m)
    mesh.polygons.foreach_set("material_index", slots)
    mesh.polygons.foreach_set("use_smooth", [True] * len(faces))
    mesh.attributes.new("shade", "FLOAT", "POINT").data.foreach_set("value", shades)
    obj = bpy.data.objects.new("nest", mesh)
    obj.location = at
    bpy.context.scene.collection.objects.link(obj)


# ---- light, air, lens -------------------------------------------------------------------
def look_up(sky):
    """The sky photo, small: where its sun is, its mean light, and a function for the colour near a direction."""
    img = bpy.data.images.load(sky)
    img.scale(512, 256)
    px = np.empty(512 * 256 * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    px = px.reshape(256, 512, 4)[:, :, :3]   # row 0 is straight down
    grey = px @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    row, col = np.unravel_index(np.argmax(grey), grey.shape)
    weight = np.cos((np.arange(256) + 0.5 - 128) / 256 * np.pi)[:, None]
    mean = float((np.minimum(grey, 50) * weight).sum() / (weight.sum() * 512))
    azimuth = lambda c: math.atan2(math.sin(2 * math.pi * ((c + 0.5) / 512 - 0.5)), -math.cos(2 * math.pi * ((c + 0.5) / 512 - 0.5)))

    def near(angle, lift=(0.5, 0.56)):
        cols = [c for c in range(512) if abs(math.remainder(azimuth(c) - angle, 2 * math.pi)) < 0.35]
        return np.minimum(px[int(lift[0] * 256):int(lift[1] * 256)][:, cols], 20).reshape(-1, 3).mean(axis=0)
    return azimuth(col), (row + 0.5) / 256 * math.pi - math.pi / 2, mean, near


def light(scene, mood, view):
    """The sky photo turned so its sun stands `sunAside` degrees left of where the camera looks, a sun lamp in
    the same place, and the horizon's own colour as haze. Returns the haze."""
    sun_at, height, mean, near = look_up(mood["skySmall"])
    want = view + math.radians(mood["sunAside"])
    # The photo may sit a little off its sun, to keep something ugly in it out of the frame.
    turn = sun_at - view - math.radians(mood.get("skyAside", mood["sunAside"]))   # the lookup direction is the world's, turned by this
    level = mood["level"] / mean
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    scene.world = world
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    where, rot, tex, bg, out = (nodes.new(f"ShaderNode{n}") for n in ("TexCoord", "Mapping", "TexEnvironment", "Background", "OutputWorld"))
    rot.inputs["Rotation"].default_value = (0, 0, turn)
    tex.image = bpy.data.images.load(mood["sky"])
    bg.inputs["Strength"].default_value = level
    links.new(where.outputs["Generated"], rot.inputs["Vector"])
    links.new(rot.outputs[0], tex.inputs["Vector"])
    haze = [float(c) * level * mood.get("hazeLight", 1.0) for c in near(view + turn)]
    # Below the horizon the photo shows the photographer's feet: the valley's air covers it.
    split, ramp, mix = nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeMapRange"), nodes.new("ShaderNodeMix")
    lo, hi = mood.get("horizon", (0.0, 0.09))
    ramp.interpolation_type = "SMOOTHSTEP"
    ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = lo, hi
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = (*[c / level for c in haze], 1)
    links.new(where.outputs["Generated"], split.inputs[0])
    links.new(split.outputs["Z"], ramp.inputs["Value"])
    links.new(ramp.outputs[0], mix.inputs["Factor"])
    links.new(tex.outputs[0], mix.inputs[7])
    links.new(mix.outputs[2], bg.inputs["Color"])
    links.new(bg.outputs[0], out.inputs[0])
    world.sun_threshold = 0   # the lamp below is the sun; the photo's own would double it
    high = max(height, math.radians(mood.get("sunLow", 8)))
    to_sun = Vector((math.cos(want) * math.cos(high), math.sin(want) * math.cos(high), math.sin(high)))
    lamp = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    lamp.data.energy, lamp.data.color, lamp.data.angle = mood["sun"], mood["sunColour"], math.radians(mood.get("sunSize", 1.5))
    lamp.rotation_euler = to_sun.to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(lamp)
    return haze


def air(haze, density):
    """Aerial perspective in every material: the further a surface, the more it is the horizon's colour."""
    for mat in bpy.data.materials:   # already there: a second look at the same scene
        for n in (mat.node_tree.nodes if mat.node_tree else ()):
            if n.label == "haze":
                n.inputs["Color"].default_value = (*haze, 1)
            elif n.label == "density":
                n.inputs[1].default_value = -density
    for mat in bpy.data.materials:
        if not mat.use_nodes or mat.node_tree is None:
            continue
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        out = next((n for n in nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
        if out is None or not out.inputs["Surface"].is_linked or any(n.label == "haze" for n in nodes):
            continue
        surface = out.inputs["Surface"].links[0].from_socket
        cam, mul, power, inv, glow, mix = (nodes.new(f"ShaderNode{n}") for n in ("CameraData", "Math", "Math", "Math", "Emission", "MixShader"))
        mul.label, glow.label = "density", "haze"
        mul.operation, power.operation, inv.operation = "MULTIPLY", "EXPONENT", "SUBTRACT"
        mul.inputs[1].default_value, inv.inputs[0].default_value = -density, 1.0
        glow.inputs["Color"].default_value = (*haze, 1)
        links.new(cam.outputs["View Distance"], mul.inputs[0])
        links.new(mul.outputs[0], power.inputs[0])
        links.new(power.outputs[0], inv.inputs[1])
        links.new(inv.outputs[0], mix.inputs[0])
        links.new(surface, mix.inputs[1])
        links.new(glow.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], out.inputs["Surface"])


# ---- the acts: each returns what to key at a frame ----------------------------------------
def flying(bird, seconds, speed, amount, bank=0.0):
    """The clip's stroke, the body kept level by the root, the legs drawn up under the tail."""
    turns = bird.flap(seconds, speed, amount)
    lift = spin(Y, bird.rig["slope"])   # the file's bird climbs; level it, and the root decides
    turns = {k: lift @ q for k, q in turns.items()}
    for leg in bird.legs:
        turns[leg[0]] = turns[leg[1]] = lift @ spin(Y, bird.rig["legsUp"])
    turns[bird.head] = spin(X, -bank * 0.6) @ spin(Y, 4)
    turns[bird.neck] = Quaternion().slerp(turns[bird.head], 0.5) @ spin(Y, bird.rig["slope"] * 0.5)
    return turns


def perched(bird, job):
    """A scanned bird: it looks out, looks down at the drop, looks up again; it breathes. The camera creeps in."""
    def pose(u, t):
        look = keys(u, [(0, 0), (0.14, 0), (0.22, 26), (0.46, 26), (0.54, -8), (0.80, -8), (0.88, 14), (1, 14)])
        down = keys(u, [(0, 0), (0.46, 0), (0.56, 20), (0.78, 20), (0.88, -4), (1, -4)])
        head = spin(Z, look + 0.7 * noise(t * 1.1, 2)) @ spin(Y, down + 0.7 * noise(t, 6))
        breath = 1 + 0.004 * math.sin(t * 3.2)
        return {"head": head}, None, spin(Z, job["facing"] + 0.4 * noise(t * 0.5, 4)), {"body": (breath, 1, breath)}, Vector(job["perch"])

    def camera(u, t):
        a, b = job["camera"]
        drift = Vector((noise(t * 0.7, 1), 0, noise(t * 0.6, 2))) * 0.004
        return Vector(lerp(tuple(a[0]), tuple(b[0]), u)), Vector(lerp(tuple(a[1]), tuple(b[1]), u)) + drift
    return pose, camera


def falling(bird, job):
    """Off the ledge, tumbling, wings beating out of step. The camera drops after it, late."""
    p, drop = job["path"], job["drop"]

    def at(u):
        return Vector((lerp(p[0], p[1], ease(u, 0, 0.8)), p[2], p[3] - drop * (0.35 * u + 0.65 * u * u)))

    def pose(u, t):
        turns = flying(bird, t + 0.2, 2.0, 0.9)
        for side, bones, seed in ((1, bird.left, 1), (-1, bird.right, 6)):
            wild = spin(X, side * (12 + 30 * noise(t * 1.6, seed))) @ spin(Z, side * 26 * noise(t * 1.9, seed + 2))
            for b in bones:
                turns[b] = wild @ turns[b]
        turns[bird.head] = spin(Z, 24 * noise(t * 1.5, 9)) @ spin(Y, -20)
        roll, pitch, yaw = 20 + 100 * ease(u, 0.05, 1) + 14 * noise(t * 1.8, 5), -5 - 60 * ease(u, 0, 0.5) + 35 * ease(u, 0.55, 1), -25 + 60 * u
        return turns, at(u), spin(Z, yaw) @ spin(Y, -pitch) @ spin(X, roll), None, None

    def camera(u, t):
        late = at(max(0, u - 0.07))
        shake = Vector((noise(t * 3, 1), 0, noise(t * 3, 2))) * 0.02 * ease(u, 0.2, 0.6)
        e, k = Vector(job["eye"]), ease(u, 0, 0.4)
        z = lerp(p[3] - 0.35, late.z, k)
        return Vector((e.x, e.y, z + e.z)) + shake, Vector((lerp(0.0, late.x, 0.6), p[2], z - 0.1))
    return pose, camera


def soaring(bird, job):
    """Up from behind the crag, two strokes, then a held glide that banks round towards us. The camera rises with it."""
    a, b, c = (tuple(x) for x in job["path"])

    def at(u):
        return Vector(arc(a, b, c, lerp(u, ease(u), 0.35)))

    def pose(u, t):
        glide = ease(u, 0.32, 0.62)
        bank = keys(u, [(0, 24), (0.25, 20), (0.7, 34), (1, 20)])
        turns = flying(bird, t + job.get("beat", 0.0), 1.1, 1.0, -bank)
        for side, bones in ((1, bird.left), (-1, bird.right)):
            span = bird.span[side]
            held = frame_of(Vector((0.05, side, 0.16 + 0.03 * noise(t, 1))), X) @ frame_of(span, X).inverted()
            for i, bone in enumerate(bones):
                turns[bone] = turns[bone].slerp(spin(X, side * 7 * i) @ held, glide)
        return turns, at(u), spin(Z, lerp(job["heading"][0], job["heading"][1], ease(u, 0.15, 0.95))) @ spin(Y, -lerp(16, 7, u)) @ spin(X, bank), None, None

    def camera(u, t):
        q, k = at(max(0, u - 0.05)), ease(u)
        lo, hi = job["eye"]
        return Vector(lerp(tuple(lo), tuple(hi), k)) + X * 0.3 * q.x, Vector((q.x, q.y, q.z + lerp(0.35, -0.1, k)))
    return pose, camera


ACTS = {"perched": perched, "fall": falling, "soar": soaring}


def depth(scene, near):
    """From here on every frame is its depth, near / z: white at `near` metres, black at the sky. What a repaint follows.
    A rigged bird's `mark` (head up, tail down) is on top; anything without one reads 0.
    ponytail: a leaf is its whole card, since one material stands in for all."""
    mat = bpy.data.materials.new("depth")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    seen, share, mark, lift, glow, out = (nodes.new(f"ShaderNode{k}") for k in ("CameraData", "Math", "Attribute", "Math", "Emission", "OutputMaterial"))
    share.operation, share.use_clamp, share.inputs[0].default_value = "DIVIDE", True, near
    links.new(seen.outputs["View Z Depth"], share.inputs[1])
    mark.attribute_name, lift.operation, lift.use_clamp = "mark", "MULTIPLY_ADD", True   # share * mark + share
    for to, source in enumerate((share.outputs[0], mark.outputs["Fac"], share.outputs[0])):
        links.new(source, lift.inputs[to])
    links.new(lift.outputs[0], glow.inputs["Color"])
    links.new(glow.outputs[0], out.inputs["Surface"])
    scene.view_layers[0].material_override, scene.world = mat, None
    scene.view_settings.view_transform, scene.view_settings.look, scene.view_settings.exposure = "Raw", "None", 0
    scene.camera.data.dof.use_dof = scene.render.use_motion_blur = scene.eevee.use_raytracing = False


def main(job):
    t0 = time.monotonic()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    library = {}
    for piece in job["pieces"]:
        place(library, job["scans"], piece)
    print("PHASE pieces", round(time.monotonic() - t0, 1), flush=True)
    bpy.context.view_layer.update()
    for spec in job.get("scatter", []):
        scatter(library, job["scans"], spec)
    print("PHASE scatter", round(time.monotonic() - t0, 1), flush=True)
    if "nest" in job:
        nest(Vector(job["nest"]["at"]), job["nest"]["radius"])
    print("PHASE nest", round(time.monotonic() - t0, 1), flush=True)
    bird = Scanned(job["bird"]) if "neck" in job["bird"] else Bird(job["bird"])
    pose, camera = ACTS[job["act"]](bird, job)

    print("PHASE bird", round(time.monotonic() - t0, 1), flush=True)
    n = job["frames"]
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.sensor_fit, cam.data.clip_start, cam.data.clip_end = "VERTICAL", 0.05, 20000
    cam.data.sensor_height, cam.data.lens = 24, job["lens"]
    cam.data.dof.use_dof, cam.data.dof.aperture_fstop = True, job["fstop"]
    cam.rotation_mode = "QUATERNION"
    # Only the frames asked for are posed; a full shot has one past each end, so the first and last have motion to blur.
    frames = sorted({f + d for f in (job.get("only") or range(n)) for d in (-1, 0, 1)})
    last = None
    for f in frames:
        u, t = f / (n - 1), f / job["fps"]
        turns, at, q, scale, feet = pose(u, t)
        bird.key(f, turns, at, q, scale, feet)
        eye, to = camera(u, t)
        q = (to - eye).to_track_quat("-Z", "Y")
        if last is not None:
            q.make_compatible(last)
        last = q
        cam.location, cam.rotation_quaternion = eye, q
        cam.data.dof.focus_distance = (bird.root.location - eye).dot(q @ Vector((0, 0, -1)))
        for path in ("location", "rotation_quaternion"):
            cam.keyframe_insert(path, frame=f)
        cam.data.dof.keyframe_insert("focus_distance", frame=f)

    r, ee = scene.render, scene.eevee
    r.engine, r.fps = "BLENDER_EEVEE", job["fps"]
    ee.shadow_pool_size = job.get("shadowPool", "512")
    bpy.context.preferences.system.gl_texture_limit = job.get("textures", "CLAMP_OFF")
    ee.taa_render_samples = job["samples"]
    ee.use_raytracing = job.get("raytracing", True)
    ee.ray_tracing_options.resolution_scale = "2"
    ee.use_shadow_jitter_viewport = True
    r.use_motion_blur, r.motion_blur_shutter = job.get("blurSteps", 0) > 0, 0.5
    ee.bokeh_max_size = 300
    ee.motion_blur_steps = max(1, job.get("blurSteps", 0))
    r.resolution_x, r.resolution_y, r.resolution_percentage = job["width"], job["height"], 100
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.compression = "PNG", "RGB", 15
    scene.view_settings.view_transform = "AgX"
    eye, to = camera(0.5, 0)
    print("PHASE scene", round(time.monotonic() - t0, 1), flush=True)
    # Several lights over one built scene, for a look; a shot has one.
    for i, change in enumerate(job.get("looks") or [{}]):
        mood = {**job["mood"], **change}
        for lamp in [o for o in scene.objects if o.type == "LIGHT"]:
            bpy.data.objects.remove(lamp)
        air(light(scene, mood, math.atan2(to.y - eye.y, to.x - eye.x)), mood["density"])
        scene.view_settings.look = mood.get("look", "AgX - Medium High Contrast")
        scene.view_settings.exposure = mood.get("exposure", 0)
        for f in (job.get("only") or range(n)) if job.get("colour", True) else []:   # a repaint reads the depth alone
            scene.frame_set(f)
            r.filepath = f"{job['outDir']}/{i * 10000 + f:04d}.png"
            bpy.ops.render.render(write_still=True)
            if "only" in job:
                print("PHASE frame", round(time.monotonic() - t0, 1), flush=True)
    if job.get("depth"):
        depth(scene, job["near"])
        for f in job.get("only") or range(n):
            scene.frame_set(f)
            r.filepath = f"{job['outDir']}/depth/{f:04d}.png"
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    with open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8") as f:
        main(json.load(f))
