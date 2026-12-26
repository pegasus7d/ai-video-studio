# SPDX-License-Identifier: GPL-3.0-or-later
"""The motion maths of a Blender shot, with no bpy in it: `python blender_moves.py` checks it."""
import math


def ease(u, a=0.0, b=1.0):
    """0 before a, 1 after b, smooth in between."""
    u = min(1.0, max(0.0, (u - a) / (b - a)))
    return u * u * (3 - 2 * u)


def lerp(p, q, u):
    return tuple(x + (y - x) * u for x, y in zip(p, q)) if isinstance(p, tuple) else p + (q - p) * u


def arc(p, q, r, u):
    """A quadratic Bezier: from p to r, pulled towards q."""
    return lerp(lerp(p, q, u), lerp(q, r, u), u)


def noise(t, seed):
    """Smooth, repeatable, within -1..1: three sines that do not share a period."""
    return sum(math.sin(t * f + seed * k) for f, k in ((2.1, 1.7), (4.7, 2.9), (7.3, 4.1))) / 3


def keys(u, points):
    """A value held and eased between (time, value) points: how a head looks about."""
    for (a, x), (b, y) in zip(points, points[1:]):
        if u <= b:
            return lerp(x, y, ease(u, a, b))
    return points[-1][1]


if __name__ == "__main__":
    assert ease(-1) == 0 and ease(2) == 1 and ease(0.5) == 0.5
    assert ease(0.1) < 0.1 and ease(0.9) > 0.9, "starts and ends slowly"
    assert arc((0, 0), (1, 2), (2, 0), 0) == (0, 0) and arc((0, 0), (1, 2), (2, 0), 1) == (2, 0)
    assert arc((0, 0), (1, 2), (2, 0), 0.5) == (1, 1), "bends towards the middle point"
    assert all(abs(noise(i / 7, 3)) <= 1 for i in range(500))
    assert max(abs(noise((i + 1) / 30, 3) - noise(i / 30, 3)) for i in range(500)) < 0.2, "no jumps at 30 fps"
    look = [(0, 0), (0.2, 0), (0.4, 30), (1, 30)]
    assert keys(0.1, look) == 0 and keys(0.7, look) == 30 and 0 < keys(0.3, look) < 30
    print("moves ok")
