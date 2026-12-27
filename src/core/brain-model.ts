/**
 * The brain: the one text model behind the script, the shots, the chat and the edits, as Ollama names it.
 * Named here and nowhere else. A pack or a profile that names no model gets this one; the two Colab
 * scripts, which run where this file is not, are held to it by `test/core/brain-model.test.ts`.
 */
export const BRAIN_MODEL = "qwen3.5-35b-a3b";
