"""Draws SHARP's 3D Gaussians on the Mac's GPU (OpenGL 4.1), because SHARP's own renderer needs CUDA.

  sidecars/.venv-sharp/bin/python -I render.py check
  sidecars/.venv-sharp/bin/python -I render.py push|truck|pan|orbit scene.ply out_dir camera.json <metres or degrees> [matched]

Same maths as gsplat's "classic" mode, which SHARP uses: project each Gaussian, sort by depth, blend in linear light.
camera.json is MapAnything's, only for the orbit's pivot, so both tools fly the same path.
"matched" stretches the path by 1.7: SHARP puts this street 1.7 times farther away than MapAnything does.
"""
import json
import math
import sys
from pathlib import Path

import moderngl
import numpy as np
from PIL import Image

W, H, FRAMES = 480, 846, 72
FINER = 3  # drawn 3x larger, then averaged: SHARP's Gaussians are finer than a 480-pixel picture
MATCHED = 1.7  # median of SHARP's depth over MapAnything's, nearer than 16 m
# The flat approximation of a Gaussian breaks beside the lens, so skip those, as the original 3DGS rasteriser does.
NEAR, WIDE = 0.2, 1.3  # metres ahead; times the half picture
ROW = 1024  # Gaussians per texture row, four texels each

VERTEX = """
#version 410
uniform sampler2D splats; uniform mat3 turn; uniform vec3 eye; uniform float f; uniform vec2 size;
in vec2 corner; in int which;
out vec2 at; flat out vec4 paint;
vec4 texel(int k) { return texelFetch(splats, ivec2(4 * (which % ROW) + k, which / ROW), 0); }
void main() {
  vec4 a = texel(0), b = texel(1), c = texel(2), d = texel(3);
  vec3 p = turn * (a.xyz - eye);
  gl_Position = vec4(2, 2, 2, 1);
  if (p.z < NEAR || any(greaterThan(abs(f * p.xy / p.z), WIDE * size / 2))) return;
  mat3 cov = turn * mat3(b.x, b.y, b.z, b.y, b.w, c.x, b.z, c.x, c.y) * transpose(turn);
  vec3 jx = vec3(f / p.z, 0, -f * p.x / (p.z * p.z)), jy = vec3(0, f / p.z, -f * p.y / (p.z * p.z));
  float xx = dot(jx, cov * jx), xy = dot(jx, cov * jy), yy = dot(jy, cov * jy);
  float mid = (xx + yy) / 2, gap = length(vec2((xx - yy) / 2, xy));
  float big = mid + gap, small = max(mid - gap, 1e-6);
  vec2 axis = gap < 1e-9 ? vec2(1, 0) : (xx > yy ? normalize(vec2(big - yy, xy)) : normalize(vec2(xy, big - xx)));
  at = corner * 3.33;
  vec2 px = f * p.xy / p.z + axis * at.x * sqrt(big) + vec2(-axis.y, axis.x) * at.y * sqrt(small);
  gl_Position = vec4(px / size * 2, 0, 1);
  paint = vec4(d.rgb, a.w);
}
""".replace("ROW", str(ROW)).replace("NEAR", str(NEAR)).replace("WIDE", str(WIDE))
FRAGMENT = """
#version 410
in vec2 at; flat in vec4 paint; out vec4 colour;
void main() { float a = paint.a * exp(-0.5 * dot(at, at)); colour = vec4(paint.rgb * a, a); }
"""


def covariance(quat, scale):
    w, x, y, z = (quat / np.linalg.norm(quat, axis=1, keepdims=True)).T
    m = np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
                  2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
                  2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)], -1).reshape(-1, 3, 3)
    m = m * scale[:, None, :]
    return m @ m.transpose(0, 2, 1)


class Splats:
    def __init__(self, xyz, cov, opacity, linear, width, height):
        self.xyz, self.size = xyz, (width, height)
        gl = self.gl = moderngl.create_standalone_context(require=410)
        rows = -(-len(xyz) // ROW)
        data = np.zeros((rows * ROW, 16), "f4")
        data[:len(xyz)] = np.column_stack([xyz, opacity, cov[:, 0], cov[:, 1, 1:], cov[:, 2, 2], np.zeros((len(xyz), 2)), linear, opacity])
        self.texture = gl.texture((ROW * 4, rows), 4, data.tobytes(), dtype="f4")
        self.texture.filter = (moderngl.NEAREST, moderngl.NEAREST)
        self.texture.use(0)
        self.program = gl.program(vertex_shader=VERTEX, fragment_shader=FRAGMENT)
        self.order = gl.buffer(reserve=4 * len(xyz), dynamic=True)
        corners = gl.buffer(np.array([-1, -1, 1, -1, -1, 1, 1, 1], "f4").tobytes())
        self.quads = gl.vertex_array(self.program, [(corners, "2f", "corner"), (self.order, "1i/i", "which")])
        self.target = gl.framebuffer([gl.texture(self.size, 4, dtype="f2")])

    def draw(self, eye, turn, f):
        """Premultiplied linear colour and coverage, top row first. `turn` takes world to camera: x right, y down, z ahead."""
        far_first = np.argsort(-((self.xyz - eye) @ turn[2])).astype("i4")
        self.order.write(far_first.tobytes())
        self.program["turn"].write(turn.T.astype("f4").tobytes())
        self.program["eye"], self.program["f"], self.program["size"] = tuple(map(float, eye)), f, self.size
        self.target.use()
        self.gl.clear()
        self.gl.enable(moderngl.BLEND)
        self.gl.blend_func = moderngl.ONE, moderngl.ONE_MINUS_SRC_ALPHA
        self.quads.render(moderngl.TRIANGLE_STRIP, instances=len(self.xyz))
        # GL's row 0 is the bottom, but y already points down here, so nothing needs flipping.
        return np.frombuffer(self.target.read(components=4, dtype="f4"), "f4").reshape(self.size[1], self.size[0], 4)


def camera(move, amount, t, pivot):
    """tools3d/blender.py's path() in SHARP's axes. The picture's own camera is the origin."""
    side, a = 2 * t - 1, 0.0
    x = z = 0.0
    if move == "push":
        z = amount * t
    elif move == "truck":
        x = amount * side
    else:
        a = math.radians(amount) * side
        if move == "pan":
            a = -a
        elif move == "orbit":
            x, z = pivot * math.sin(a), pivot * (1 - math.cos(a))
        else:
            raise SystemExit(f"no move called {move}")
    return np.array([x, 0, z]), np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0.04045) + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 0.0031308) ** (1 / 2.4) - 0.055)


def load(ply):
    from plyfile import PlyData

    d = PlyData.read(ply)
    v = d["vertex"]
    get = lambda *names: np.stack([v[n] for n in names], -1).astype("f8")  # noqa: E731
    colour = to_linear(get("f_dc_0", "f_dc_1", "f_dc_2") * 0.28209479177387814 + 0.5)
    cov = covariance(get("rot_0", "rot_1", "rot_2", "rot_3"), np.exp(get("scale_0", "scale_1", "scale_2")))
    return (get("x", "y", "z"), cov, 1 / (1 + np.exp(-get("opacity")[:, 0])), colour), d["intrinsic"]["intrinsic"][0], d["image_size"]["image_size"]


def moved(move, ply, out, camera_json, amount, matched=None):
    splats, focal, (width, _) = load(ply)
    pivot = json.loads(Path(camera_json).read_text())["medianDepth"]
    amount = float(amount)
    if matched:
        pivot *= MATCHED
        amount *= MATCHED if move in ("push", "truck") else 1
    print(f"{len(splats[0])} Gaussians, metres at 5/50/95% = {np.percentile(splats[0][:, 2], [5, 50, 95]).round(2).tolist()}, "
          f"lens {math.degrees(2 * math.atan(width / 2 / focal)):.1f} degrees", flush=True)
    scene = Splats(*splats, W * FINER, H * FINER)
    # 1% tighter than the picture's own lens, as in blender.py.
    f = float(focal) * W * FINER / float(width) * 1.01
    for n in range(1, FRAMES + 1):
        t = (n - 1) / (FRAMES - 1)
        eye, turn = camera(move, amount, t * t * (3 - 2 * t), pivot)
        px = scene.draw(eye, turn, f).reshape(H, FINER, W, FINER, 4).mean((1, 3))
        cover = px[..., 3:]
        # Black shows through thin cover, as in SHARP's own renderer; magenta is a hole: under half covered.
        rgb = np.where(cover < 0.5, [1, 0, 1], to_srgb(px[..., :3]).clip(0, 1))
        Image.fromarray((rgb * 255 + 0.5).astype("u1")).save(f"{out}/f{n:04d}.png", compress_level=1)
        if n in (1, 19, 36, 54, 72):
            hole, thin = cover[..., 0] < 0.5, (cover[..., 0] >= 0.5) & (cover[..., 0] < 0.95)
            Image.fromarray(np.stack([hole | thin, hole & False, hole], -1).astype("u1") * 255).save(f"{out}/mark{n:04d}.png")


def check():
    """The GPU against a slow reference written out pixel by pixel: rotated, overlapping, partly off screen, one behind the camera."""
    rng = np.random.default_rng(1)
    n, w, h, f = 40, 96, 128, 110.0
    xyz = rng.uniform([-1.5, -2, 2], [1.5, 2, 6], (n, 3))
    xyz[0, 2] = -3
    cov = covariance(rng.normal(size=(n, 4)), rng.uniform(0.03, 0.4, (n, 3)))
    opacity, colour = rng.uniform(0.2, 1, n), rng.uniform(0, 1, (n, 3))
    eye, turn = camera("orbit", 12, 0.9, 4.0)
    got = Splats(xyz, cov, opacity, colour, w, h).draw(eye, turn, f)
    p = (xyz - eye) @ turn.T
    grid = np.stack(np.meshgrid(np.arange(w) + 0.5 - w / 2, np.arange(h) + 0.5 - h / 2), -1)
    want = np.zeros((h, w, 4))
    for i in np.argsort(-p[:, 2]):
        x, y, z = p[i]
        if z < NEAR or abs(f * x / z) > WIDE * w / 2 or abs(f * y / z) > WIDE * h / 2:
            continue
        J = np.array([[f / z, 0, -f * x / z**2], [0, f / z, -f * y / z**2]]) @ turn
        d = grid - f * np.array([x, y]) / z
        m = np.einsum("hwi,ij,hwj->hw", d, np.linalg.inv(J @ cov[i] @ J.T), d)
        a = (opacity[i] * np.exp(-0.5 * m))[..., None]
        want = np.concatenate([colour[i] * a, a], -1) + (1 - a) * want
    worst = np.abs(got - want).max()
    assert want[..., 3].max() > 0.9 and worst < 0.02, worst
    # Something brushing past the lens must not smear over the whole picture, which a push did at first.
    beside = Splats(np.array([[0.5, 0, 0.05]]), covariance(np.array([[1.0, 0, 0, 0]]), np.full((1, 3), 0.1)), np.ones(1), np.ones((1, 3)), w, h)
    smear = beside.draw(np.zeros(3), np.eye(3), f).max()
    assert smear == 0, smear
    # Turning left (a pan's start) moves the picture right; stepping right moves it left.
    assert camera("pan", 10, 0, 1)[1][0] @ [0, 0, 1] > 0 and camera("truck", 1, 1, 1)[0][0] == 1
    print(f"ok, worst difference {worst:.4f}")


if __name__ == "__main__":
    check() if sys.argv[1] == "check" else moved(*sys.argv[1:])
