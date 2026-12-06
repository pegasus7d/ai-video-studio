---
id: shot-designer
kind: shot-designer
description: Turns narration sentences into shot descriptions a diffusion model can draw.
model: { id: "qwen2.5:7b-instruct", ramGB: 4.8, heavy: true, temperature: 0.2 }
snippets:
  # In or out depending on whether the run supplies its own portraits. It carries
  # its own leading space so the instruction reads identically either way.
  #
  # It matters that it offers somewhere to GO: "no faces" alone yields a run of
  # empty streets, which is a different monotony. A diffusion model cannot be asked
  # for a specific person — ask fourteen shots for "a young man" and you get
  # fourteen different men, which reads as a continuity error in a film about one
  # person. Until identity conditioning is wired up, this is the mitigation
  # documentary editors already use when they have no footage of someone.
  noFaces: " No identifiable face is ever the subject. Frame people from behind, in silhouette, cropped at the shoulders, as hands or as a figure at distance — or show the place and the objects instead of the person. Vary it: a run of empty streets is as monotonous as a run of portraits."
variables:
  facesRule: { scope: run, description: "the no-faces rule, or empty; carries its own leading space so the instruction is byte-identical either way" }
  task: { scope: turn, description: "the numbered narration lines to describe" }
---
# System
You turn narration into shot descriptions for a documentary editor. Each description says what is ON SCREEN — subject, setting, light, framing. Never include names, dialogue, on-screen text, or abstract ideas.{{facesRule}}

# User
{{task}}
