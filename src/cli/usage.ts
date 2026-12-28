/**
 * What `avs` says it does.
 *
 * Its own file because index.ts is at the 200-line budget and this is the one part
 * of it that only grows: every command added writes a line here.
 */
export const USAGE = `avs run <fixtureDir> [options]   (--profile footage: the clips in <fixtureDir>/video/, end to end,
           transcribed; then edit them in words through the cutter: trim, split, move, cut_words…;
           --profile mock-track: made-up measurements, for the effect op in seconds)
avs doctor [--profile <id>] [--fetch]
avs trace  [--run <id>] [--project <id>] [--stage <kind>] [--unit <id>] [--failed] [--json]
           [--llm [--full]]   every LLM prompt and response, in order
avs timeline [--run <id>] [--failed] [--json]   one run step by step: stage > unit > model call
avs graph --run <id> [--json]                    a run as its workflow: each node's status, time, units, outputs, and why it failed
avs recipe list | show <id> [--json] | check <id> | estimate <id> [--minutes <n>]
avs recipe edit <id> [--as <name>] <op> ...      set <tool> <key>=<value> | tool <node> <a,b> | off|on <node> | wire|unwire <from> <to>
avs recipe run <id> <fixture-dir>                the same as avs run, with that recipe
avs cast list | set <who> [<voice>] [--style <words>] | sample <who> | check --run <id>   who speaks as whom, and whether a film kept to it
avs episode new | import | plan | show | check | say | edit | approve | make | join <id>   a film made scene by scene (docs/08-running.md);
           "avs episode" alone explains each, "avs episode show" lists the episodes
avs shorts plan | edit | make <episode>          three Shorts cut from a finished episode; \`avs shorts --help\`
avs youtube upload | playlists | tidy | stats    the channel; a dry run until --confirm; \`avs youtube --help\`
avs chat <link | thr_id> [--json]   one chat debugged: every turn, every run it started, then problems
           (refused turns, failed runs, stage errors, foreign attachments, missing files)
avs check-film [--run <id>] [--json]   what is weak about a film, as numbers
avs tool <name> [--json '<args>']   call a director tool by hand, e.g.
           check_film '{"source":"pixels"}'   audit what the page draws, in Chrome
           verify_render '{}'                 does the file match its Timeline
           look_film '{}'                     contact sheets + where the text is drawn
           read_tracks '{}'                   a footage film's cuts, hands, reaches, matte
           read_timeline '{}'                 a footage film's clips and overlays, by stable id
avs diff <a.mp4> <b.mp4> [--threshold 0.98] [--json]   two renders frame by frame: identical
           frames (framemd5), SSIM, and the differing frames as cells with their times
           find_block '{"query":"a name"}'    motion-graphics blocks, with what each lets you fill
avs diff-prompts --run <idA> --against <idB>
avs redo <stage> --from-run <id> [--set providers.<id>.<key>=<value> ...]

  redo re-runs ONE stage against the frozen upstream of an earlier run, instead of
  paying for a whole render to test a one-line change. Downstream stages follow,
  because their inputs changed. A step that costs GPU units (painted shots, an
  upscale) runs only when it is the stage named; otherwise redo stops and says so.

  --fetch          pre-download the weights the profile needs, so a first
                   render is a render and not a silent download
  --profile <id>   routing profile (default: base)
  --format <id>    output shape    (default: demo; with clips in video/, long or short by the
                   first clip's shape; \`auto\` does the same and is long without clips)
  --topic <text>   overrides <fixtureDir>/topic.txt
  --minutes <n>    target length for the script stage (default: 1)
  --seed <n>       default: 0
  --animate <lvl>  image-to-video, where the profile routes a tool for it (none of ours does):
                   off | hero (the opening shot) | all
                   (every shot). A shot marked with the \`animate\` edit op moves whatever the level.
  --language <xx>  the film's language, ISO 639-1 (default: the profile's; a Devanagari
                   <fixtureDir>/narration.txt makes it hi). narration.txt, if present, is spoken
                   word for word, one line a sentence — no script is written (ADR 0032)
  --edits <path>   an Edits document the render carries (the chat writes one for joined clips)
  --project <id>   default: the fixture directory name
`;
