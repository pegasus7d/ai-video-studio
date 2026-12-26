"""Runs $CMD in the VM's shell, because `colab exec` takes only Python."""
import os
import subprocess

r = subprocess.run(["bash", "-c", os.environ["CMD"]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
print(f"{r.stdout}@exit {r.returncode}", flush=True)
