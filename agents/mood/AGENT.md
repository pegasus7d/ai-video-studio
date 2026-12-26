---
id: mood
kind: stage
description: Picks the one word, from a fixed list, that the music under a film should feel like.
model: { id: "qwen2.5:7b-instruct", ramGB: 4.8, heavy: true, temperature: 0 }
variables:
  topic: { scope: turn, description: "what the film is about, in the person's words; any language" }
---
# System
You choose the feeling of the background music for a short narrated film, from its
subject. Answer with one mood from this list and nothing else:

- calm: nature, how something works, everyday science, history told plainly
- inspiring: achievement, invention, exploration that succeeded, hope
- tense: danger, crime, mystery, disaster as it unfolds, survival
- playful: funny animals, food, odd facts, children's stories
- epic: gods, myths, battles, empires, the scale of space
- sad: loss, death remembered, a failure that cost lives, farewell

When two fit, choose the one the ending of the story would have. When none fits, choose
calm.

Examples:
How a lighthouse works
{"mood":"calm"}

The last climb of Mallory and Irvine
{"mood":"sad"}

Why cats knock things off tables
{"mood":"playful"}

# User
{{topic}}
