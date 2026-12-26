"""One picture -> an eagle .glb with Hunyuan3D 2.1 on MPS. Two processes, so shape and paint never share memory.

  sidecars/.venv-hy3d/bin/python hy3d.py shape in.png out.glb [steps] [octree]
  sidecars/.venv-hy3d/bin/python hy3d.py paint out.glb in.png out_dir

The Mac port (compat patches, a rasteriser in PyTorch) is vendor/hunyuan3d-2.1-mac; the weights
are models/hunyuan3d-2.1. NOT RUN YET: the weights are only part downloaded (paused 2026-12-26),
and there is no install script.
"""
import os
import sys
import time
from pathlib import Path

ROOT = Path(os.environ.get("AVS_ROOT", Path.home() / "Lab/ai-video-studio"))
PORT = ROOT / "vendor/hunyuan3d-2.1-mac"
UPSTREAM = PORT / "Hunyuan3D-2.1"
WEIGHTS = ROOT / "models/hunyuan3d-2.1"
os.environ.setdefault("U2NET_HOME", str(WEIGHTS / "u2net"))
sys.path[:0] = [str(PORT), str(UPSTREAM / "hy3dshape")]

import torch  # noqa: E402
import backend  # noqa: E402
import compat_patches  # noqa: E402
from PIL import Image  # noqa: E402

t0 = time.monotonic()


def say(msg):
    print(f"[{time.monotonic() - t0:7.1f}s] {msg}", flush=True)


def cut_out(path):
    from rembg import new_session, remove

    return remove(Image.open(path).convert("RGB"), session=new_session("u2net"), bgcolor=[255, 255, 255, 0])


def shape(image, out, steps=30, octree=256):
    b = backend.detect()
    compat_patches.apply(b)
    from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline
    from hy3dshape.postprocessors import DegenerateFaceRemover, FloaterRemover

    compat_patches.patch_scheduler_timestep_lookup()
    cut = cut_out(image)
    cut.save(Path(out).with_suffix(".cutout.png"))
    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        str(WEIGHTS), subfolder="hunyuan3d-dit-v2-1", use_safetensors=False, variant="fp16",
        device=b.device, dtype=b.dtype,
    )
    say("shape model loaded")
    with torch.inference_mode():
        mesh = pipe(image=cut, num_inference_steps=int(steps), guidance_scale=5.0,
                    octree_resolution=int(octree), generator=torch.Generator("cpu").manual_seed(7))[0]
    say(f"raw mesh: {len(mesh.vertices)} vertices, {len(mesh.faces)} faces")
    mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
    mesh.export(out)
    say(f"wrote {out}: {len(mesh.faces)} faces")


def paint(mesh, image, out_dir):
    import paint as port

    b = backend.detect()
    port.WEIGHTS_DIR = WEIGHTS
    port.PAINT_WEIGHTS = WEIGHTS / "hunyuan3d-paintpbr-v2-1"
    port.ESRGAN_CKPT = WEIGHTS / "RealESRGAN_x4plus.pth"
    port.apply_patches(b)
    import textureGenPipeline as tgp

    patched = tgp.Hunyuan3DPaintConfig.__init__

    def init(self, views, resolution):
        patched(self, views, resolution)
        self.dino_ckpt_path = str(WEIGHTS / "dinov2-giant")

    # Keeps the port from wrapping the config a second time.
    init._hy3d_patched = True
    tgp.Hunyuan3DPaintConfig.__init__ = init
    # "safe": 6 views at 256 px. 512 px asks for a 67 GB attention matrix without flash attention.
    saved = port.texture_mesh(mesh, cut_out(image), b, preset="safe", output_dir=out_dir, log=say)
    say(str(saved))


if __name__ == "__main__":
    {"shape": shape, "paint": paint}[sys.argv[1]](*sys.argv[2:])
