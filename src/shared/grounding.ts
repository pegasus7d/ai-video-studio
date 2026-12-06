/**
 * Check narration against its source notes, deterministically.
 *
 * A 7B model does not merely fill gaps — it CONTRADICTS explicit source lines. Given
 * notes naming Destin Daniel Cretton as director it wrote "Director Jon Watts", and
 * given notes saying a camera was never recovered it placed it in the Smithsonian.
 * Asking the same model to check its own work would compound the problem; every error
 * observed was a proper noun or figure absent from the notes, and that is mechanical.
 *
 * This is a smoke alarm, not a fact checker. It cannot see a wrong RELATION between two
 * supported terms ("Zendaya directs"), so it lowers the rate of confident invention
 * rather than making output safe to publish unread.
 */

/** Sentence openers and discourse words that carry no claim. */
/** Adverbs and connectives that open a sentence and get swept into a proper-noun run.
 *  "Meanwhile Bill Metzger" matched nothing and flagged a name that WAS in the notes. */
const OPENERS = new Set([
  "meanwhile", "however", "then", "later", "soon", "today", "tonight", "yesterday",
  "eventually", "finally", "suddenly", "instead", "afterwards", "afterward",
  "elsewhere", "together", "throughout", "during", "within", "above", "below",
  "four", "three", "two", "one", "five", "six", "seven", "eight", "nine", "ten",
]);

const NEUTRAL = new Set([
  "the", "a", "an", "and", "but", "or", "if", "when", "while", "after", "before",
  "this", "that", "these", "those", "it", "its", "they", "their", "there", "then",
  "he", "she", "his", "her", "we", "our", "you", "your", "i",
  "in", "on", "at", "by", "for", "from", "with", "without", "to", "of", "as",
  "his", "despite", "although", "though", "because", "since", "early", "later",
  "both", "each", "every", "no", "not", "now", "yet", "still", "only", "even",
]);

export interface GroundingOptions {
  /** Extra terms to accept, e.g. the topic or title the caller supplied. */
  readonly allow?: ReadonlyArray<string>;
}

/**
 * Proper nouns and figures that appear in `text` but nowhere in `sources`.
 * Empty sources means nothing can be checked, so nothing is reported.
 */
export function unsupportedClaims(
  text: string,
  sources: string,
  opts: GroundingOptions = {},
): string[] {
  if (sources.trim() === "") return [];

  const haystack = normalise(`${sources} ${(opts.allow ?? []).join(" ")}`);
  const found = new Map<string, true>();

  for (const term of properNouns(text)) {
    if (!` ${haystack} `.includes(` ${normalise(term)} `)) found.set(term, true);
  }
  for (const figure of figures(text)) {
    if (/^\d/u.test(figure)) {
      // Compare digits only: "26,800" in the text against "26,800 feet" in the notes.
      if (!haystack.replace(/[^0-9 ]/gu, "").includes(figure.replace(/[^0-9]/gu, ""))) {
        found.set(figure, true);
      }
    } else if (!` ${haystack} `.includes(` ${figure} `)) {
      found.set(figure, true);
    }
  }
  return [...found.keys()];
}

/** Runs of capitalised words, minus anything that is merely a sentence opener. */
function properNouns(text: string): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/u)) {
    const words = sentence.trim().split(/\s+/u);
    let run: string[] = [];
    let runStart = 0;
    const flush = () => {
      // A SINGLE capitalised word at the start of a sentence is capitalised by grammar,
      // not by being a name — "Released on 31 July" is not a claim about someone called
      // Released. A multi-word run there ("Tom Holland returns") still counts. The cost
      // is missing a lone proper noun that opens a sentence; the alternative is a false
      // alarm on every sentence, which would train the reader to ignore the warnings.
      // Drop a sentence-opening adverb that has been swept into the run, then apply
      // the single-word rule to what is left.
      let words = run;
      if (runStart === 0 && words.length > 1 && OPENERS.has((words[0] ?? "").toLowerCase())) {
        words = words.slice(1);
      }
      if (words.length > 1 || (words.length === 1 && runStart > 0)) out.push(words.join(" "));
      run = [];
    };
    for (const [i, raw] of words.entries()) {
      const word = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      const capitalised = /^\p{Lu}/u.test(word) && word.length > 1;
      if (capitalised && !NEUTRAL.has(word.toLowerCase())) {
        if (run.length === 0) runStart = i;
        run.push(word);
      } else flush();
    }
    flush();
  }
  return out.filter((t) => !NEUTRAL.has(t.toLowerCase()));
}

/**
 * Numbers that carry a claim: three digits or more, anything with a thousands
 * separator, and small numbers written as WORDS.
 *
 * The word case is not hypothetical. A revise pass rewrote "Four years" as "Three
 * years" and it shipped, because the check only looked at numerals of three digits or
 * more. A changed quantity is exactly the kind of error this exists to catch.
 */
const NUMBER_WORDS = [
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "twenty", "thirty", "forty", "fifty", "hundred", "thousand",
];

function figures(text: string): string[] {
  const numerals = [...text.matchAll(/\b\d{1,3}(?:,\d{3})+\b|\b\d{3,}\b/gu)].map((m) => m[0]);
  const words = [...text.toLowerCase().matchAll(
    new RegExp(`\\b(${NUMBER_WORDS.join("|")})\\b`, "gu"),
  )].map((m) => m[0]);
  return [...numerals, ...words];
}

/** Punctuation is dropped on both sides: the notes write "Spider-Man: Brand New Day"
 *  and the narration writes it without the colon, which is not a discrepancy. */
const normalise = (s: string) =>
  s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/gu, " ").trim();

export interface GroundedReviseOptions {
  readonly prose: string;
  readonly sources: string;
  /** The grounding block to repeat in the revise prompt. */
  readonly grounding: string;
  readonly allow: ReadonlyArray<string>;
  ask(prompt: string): Promise<string>;
  report(message: string): void;
}

/**
 * One targeted revise pass against the unsupported terms, then report what survives.
 *
 * Deliberately does NOT fail: the stage would fall through to the next provider in the
 * chain and quietly substitute a fixture, hiding the problem. A run that says which
 * claims it could not support is more useful than one that silently degrades.
 */
export async function groundedRevise(opts: GroundedReviseOptions): Promise<string> {
  const check = (text: string) =>
    unsupportedClaims(text, opts.sources, { allow: opts.allow });

  let prose = opts.prose;
  let unsupported = check(prose);
  if (unsupported.length === 0) return prose;

  opts.report(`unsupported, revising: ${unsupported.join(", ")}`);
  prose = await opts.ask(
    `This narration contains details that are not in the notes: ${unsupported.join("; ")}.\n` +
      `Rewrite it with every one of those removed. Do not replace them with other ` +
      `specifics — say less instead.\n"""${prose}"""\nReturn only the narration.` +
      opts.grounding,
  );

  unsupported = check(prose);
  if (unsupported.length > 0) {
    opts.report(`STILL UNSUPPORTED after revision: ${unsupported.join(", ")}`);
  }
  return prose;
}
