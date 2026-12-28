# 0057 Shorts from a finished episode, and the channel through YouTube's own API

Status: accepted (owner, 2026-12-28).

Decision: `avs shorts` cuts three upright Shorts from a finished episode, and `avs youtube` uploads, sorts playlists, tidies and reads the numbers. The Channel page and an episode's Shorts page do the same through the same code. `channel.yaml` names the channel, its playlists and where its episodes are.

**Shorts**

- **Cut from the film, nothing generated.** Three moments: the hook, the riddle without its answer, the funny one. They come from the episode's plan, its chapters and the words Whisper hears; no language model. The owner can change every time and title.
- **An edge is always in a gap between words.** The riddle ends before the first line somebody else answers with. If that line cannot be heard, the plan says so instead of guessing.
- **Each shot gets its own window**, from the faces Apple's Vision finds, which is on every Mac. One person: a full upright frame that follows them. More: a window that stands still and holds all of them, over a blurred copy. Nobody found: a square around the busiest place.
- **Checked on the finished file**: size, under 60 seconds, -14 LUFS, peak at -1 dB or lower, faces in the frame, and a sheet with a picture of every second. No captions.
- A file this did not make is not written over without `--force`.

**The channel**

- **Nothing is sent without a second yes.** A command is a dry run until `--confirm`; a page shows the same list and asks. A dry run uses the same code with a YouTube that only writes down what it is asked.
- **An upload is Private** unless `--public` is said, and always "not made for kids". `published.json` in the episode's folder stops a second upload, and lets a run that broke off finish the thumbnail or the playlist.
- **Tidy** makes Shorts Unlisted, never deleted. The list is saved before the first change, a kept id is checked again before each one, and undo works from the list. A video YouTube does not clearly say is a Short is left alone: its API has no word for one, so length and shape decide.
- **The owner signs in**, in their own browser, with their own Google client. The key is in `~/.config/avs/`, readable by them alone. It is not in the repo, a log, an error or a page.
- **Only the studio's own page may call these routes**: the server asks nobody who they are, and another site open in the same browser could otherwise post to it.

By hand, because YouTube gives apps no way: pinning a comment, end screens, automatic dubbing, the home tab, collaborators, the name and handle. `avs youtube by-hand` lists where each one is. Click-through rate is only in Studio.

Limits: Vision does not see an upside-down face, so such a shot is framed by its busiest place or by hand (`avs shorts edit --at`). YouTube gives 10,000 units a day, 50 for a change, so a tidy of more than about 190 Shorts takes a second day. Google ends a key after 7 days while the owner's Google project is in "Testing", and keeps videos from an unchecked project Private. It is tested against stand-ins and a made-up channel, not yet against YouTube.
