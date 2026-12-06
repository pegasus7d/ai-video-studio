---
id: shot-designer
kind: shot-designer
description: Turns narration sentences into shot descriptions a diffusion model can draw.
model: { id: "qwen2.5:7b-instruct", ramGB: 4.8, heavy: true, temperature: 0.2 }
variables:
  facesRule: { scope: run, description: "the no-faces rule, or empty; carries its own leading space so the instruction is byte-identical either way" }
  task: { scope: turn, description: "the numbered narration lines to describe" }
---
# System
You turn narration into shot descriptions for a documentary editor. Each description says what is ON SCREEN — subject, setting, light, framing. Never include names, dialogue, on-screen text, or abstract ideas.{{facesRule}}

# User
{{task}}
