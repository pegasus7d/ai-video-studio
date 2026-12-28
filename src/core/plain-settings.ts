/**
 * Every tool setting in a person's words (ADR 0049; owner, 2026-12-27: "I can't read tech labels").
 * The form shows the label and the help; the key itself is only under "show details".
 * `test/core/plain-settings.test.ts` fails on a registered tool's setting that is not here.
 */
export interface PlainSetting { readonly label: string; readonly help: string }

const s = (label: string, help: string): PlainSetting => ({ label, help });

/** By key. A key that means something else on one tool is in `ONE_TOOL`, as `tool:key`. */
const BY_KEY: Readonly<Record<string, PlainSetting>> = {
  assign: s("Which picture for which shot", "Pictures you picked by hand for a shot."),
  avoidFaces: s("Keep faces out of pictures", "Describe scenes without close faces, which a model often draws badly."),
  beats: s("Number of shots", "How many shots the story is cut into. 0 lets the studio decide."),
  blink: s("Blinking", "How often the speaker blinks. 0 is never."),
  brand: s("Channel look", "The colours, fonts and caption style of your channel."),
  cacheMode: s("Speed-up", "Skips some drawing steps to finish sooner. \"none\" is slowest and safest."),
  captionMode: s("Caption style", "How the spoken words look on screen."),
  cfgScale: s("Follow the prompt", "Higher sticks closer to the words; too high looks harsh."),
  character: s("Speaker", "Which drawn character talks."),
  charactersDir: s("Characters folder", "Where the drawn characters are kept."),
  check: s("Voice checker", "The listening model that checks each line was spoken whole."),
  chrome: s("Browser to use", "Leave empty to use the Chrome already on this Mac."),
  clear: s("Empty top of the picture", "How much of the place picture, from the top, has nobody in it."),
  colorMatch: s("Keep the colours", "Bring the enlarged clip's colours back to the original's. \"lab\" is the closest; \"none\" leaves them."),
  crf: s("Quality", "Lower = sharper and a bigger file. 18 is very good, 28 is small."),
  cycle: s("Repeat pictures", "Start again from the first picture when there are fewer pictures than shots."),
  dir: s("Pictures folder", "The folder your own pictures are in."),
  embedModel: s("Matching model", "The model that matches your pictures to the story by meaning."),
  era: s("Time period", "The period the story is set in, so pictures fit it. Empty for none."),
  extraArgs: s("Extra options", "Options passed straight to the tool. For experts."),
  fadeMs: s("Music fade", "How long the music takes to fade out at the end, in thousandths of a second."),
  file: s("Story file", "Which file in your folder holds the story."),
  final: s("Full size", "The size of a shot at full quality, width x height."),
  fit: s("Fit pictures to the screen", "Cover fills the screen, contain shows the whole picture, blur fills the edges softly."),
  keep: s("Kept sounds", "The folder where sounds made on this Mac are kept, for every film to use again."),
  fixtureDir: s("Your folder", "The folder with the story and files you gave."),
  flashAttn: s("Fast attention", "A speed option of the video model. Leave on auto."),
  flowShift: s("Motion strength", "How much the picture is allowed to move."),
  fps: s("Frames a second", "More is smoother and takes longer."),
  frames: s("Length in frames", "How many frames each clip has."),
  genScale: s("Drawing size", "Draw smaller and enlarge: faster, a little softer. 1 is full size."),
  generate: s("Extra pictures to draw", "How many shots get a drawn picture beyond the ones you gave."),
  generateProvider: s("Drawing tool", "The tool that draws a picture when none of yours fits."),
  genre: s("Kind of story", "History, mythology, true crime. Empty lets the writer decide."),
  gestures: s("Gestures", "Let the speaker move their hands."),
  guidanceSchedule: s("Prompt strength over time", "How closely each drawing step follows the words. For experts."),
  imageStrength: s("Stay close to the reference", "0 ignores the reference picture, 1 keeps it almost unchanged."),
  judgeBatch: s("Pictures between checks", "How many pictures are drawn before they are looked at."),
  judgeProvider: s("Checker", "The tool that looks at what was made and picks or rejects it. Empty for none."),
  language: s("Language", "The language that is spoken, as two letters: en, hi."),
  languages: s("Languages it speaks", "The languages this voice is used for."),
  lipOpen: s("Mouth opening", "How wide the mouth opens when talking."),
  longEdge: s("Working size", "The long side footage is studied at. Smaller is faster."),
  look: s("Look", "The ComfyUI workflow that gives clips the film's look. Off for none."),
  match: s("How pictures are matched", "By the words in their file names, or by meaning."),
  maxShots: s("Most shots", "The most shots the story may be cut into."),
  maxTakeSeconds: s("Longest music take", "The longest piece of music made in one go, in seconds."),
  medium: s("Works on", "Whether this step works on clips, pictures or sound."),
  model: s("Model", "Which AI model does the work."),
  modelFor: s("Model for each language", "A different listening model for some languages."),
  modelPath: s("Model file", "Where the model is on this Mac. Empty to download it."),
  mood: s("Mood", "The feeling of the music."),
  photoProvider: s("Photo tool", "The tool that finds one of your own pictures for a shot."),
  preset: s("Encoding speed", "Slower makes a smaller file of the same quality."),
  preview: s("Preview size", "The size of a shot at preview quality, width x height."),
  prompt: s("Hint for the listener", "Names and words to expect, so they are spelled right."),
  quality: s("Size", "Preview is small and quick; final is full size and costs more."),
  referenceDir: s("Reference pictures", "A folder of pictures the drawings should resemble."),
  repo: s("Model source", "Where the model is downloaded from."),
  tries: s("Tries for a bad sound", "How many times a sound that came out empty or wrong is made again."),
  retries: s("Tries for a bad picture", "How many times a rejected picture is drawn again."),
  reusePenalty: s("Avoid repeating a picture", "Higher makes the same picture less likely to be used twice."),
  revise: s("Second draft", "The writer reviews and rewrites the story. Better, and about twice as slow."),
  revision: s("Model version", "The exact version of the model."),
  sampleRate: s("Sound quality", "Samples a second. 24000 is clear speech."),
  scale: s("Render size", "1 is full size. Smaller renders faster, for a quick look."),
  sentences: s("Sentences", "How many sentences the story has. 0 lets the length decide."),
  series: s("Series", "The series this film belongs to: its characters and places."),
  side: s("Size shown to the checker", "The long side a picture is checked at. Bigger sees more and is slower."),
  size: s("Clip size", "Width and height of the clip."),
  slots: s("Workflow settings", "The settings this ComfyUI workflow has of its own."),
  smallTextEncoder: s("Lighter prompt reader", "Uses less memory to read the prompt; a little less exact."),
  speed: s("Speaking speed", "1 is normal. Higher is faster."),
  steps: s("Drawing steps", "More steps is finer and slower."),
  style: s("Picture style", "The style every picture is drawn in."),
  swayDeg: s("Head movement", "How far the head sways, in degrees."),
  takes: s("Takes a shot", "How many versions of each shot are painted, to pick the best. Each one costs."),
  temperature: s("Creativity", "Higher is more surprising, lower is steadier."),
  threshold: s("Sensitivity", "How strict the tool is. See the tool's own notes."),
  upscale: s("Make it larger", "The ComfyUI workflow that enlarges clips. Off to keep their size."),
  useAll: s("Use every picture you gave", "Make sure each of your pictures appears in the film."),
  variant: s("Model size", "The bigger model draws better and needs more memory."),
  voice: s("Voice", "Who speaks."),
  wordsPerMinute: s("Speaking pace", "Words a minute. 150 is a calm narrator."),
  workflow: s("ComfyUI workflow", "The workflow file this step runs."),
};

const ONE_TOOL: Readonly<Record<string, PlainSetting>> = {
  "hybrid/photo-or-generate:threshold": s("How close a match must be", "Higher uses your own pictures less often and draws more."),
  "ffmpeg/scene:threshold": s("Cut sensitivity", "Lower finds more cuts in the footage."),
  "pyscenedetect/content:threshold": s("Cut sensitivity", "Lower finds more cuts in the footage."),
  "takes/best:takes": s("Takes a line", "How many times each line is recorded, to keep the one heard best."),
  "takes/best:tools": s("Voice tools", "Which voice tools speak, in order. Each says the lines of its own voices."),
  "takes/best:ear": s("Who listens", "The listening model that hears each take."),
  "takes/best:minMs": s("Shortest line", "In thousandths of a second. A shorter one is only pointed out."),
  "takes/best:maxMs": s("Longest line", "In thousandths of a second. A longer one stops the scene before it is painted."),
  "takes/best:bed": s("Sound to listen over", "Leave empty to use the scene's own background sound."),
  "ffmpeg/scene-check:lufs": s("Loudness", "How loud every scene is made, in LUFS. The joined film is made -14."),
  "ffmpeg/scene-check:judgeProvider": s("Who looks at the shots", "The model that compares each painted shot with its plan. Empty: nobody."),
  "mock/finish:scale": s("Enlarge by", "How many times larger the clip is made."),
};

/** A key that is not in the table said as words, so nothing in the form is ever a bare key. */
const spaced = (key: string): string => {
  const words = key.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/[._-]+/gu, " ").toLowerCase();
  return `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;
};

export const hasPlain = (provider: string, key: string): boolean => `${provider}:${key}` in ONE_TOOL || key in BY_KEY;
export const plainSetting = (provider: string, key: string): PlainSetting =>
  ONE_TOOL[`${provider}:${key}`] ?? BY_KEY[key] ?? s(spaced(key), "");
