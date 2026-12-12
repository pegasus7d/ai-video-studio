# `track` corpus

Accuracy and cost of the footage analysis (plan 07 §3.2, §4.8, slice S12): `shots`,
`landmarks` and `matte`, **per provider**, through one runner:

    bun run scripts/experiments/track.ts [--only <provider id>] [--fps 15]

It runs every provider over every clip in `cases.json`, one provider at a time (one
heavy model resident), and writes `latest.json`. Check nothing else is running first
(`pgrep -fl 'scripts/eval.ts|avs run|sidecar'`): the times are wall clock.

## What is in it, and what is not yet

Plan 07 §10 Q2 — will the owner shoot and label ten clips? — is **unanswered**. The
gate for all of (g) rests on clips like the owner's own, so this corpus is built in
two parts:

1. **Seven clips here now** (`clips/`), six openly licensed and one generated, each with
   its licence, author, source page, changes and sha256 in `cases.json`. They were
   chosen for what they break: three people waving (motion blur, more than one person),
   three signing clips (vertical, 60 fps, low resolution, hands crossing the body),
   street juggling (fast motion, held objects, a small person over a crowd), a person
   holding a camera to her face with a burned-in caption and **one real cut**, and a
   test pattern with nobody in it (every frame must be `unresolved`).
2. **Ten slots awaiting the owner** (`owner-01` … `owner-10`, `awaiting: "owner"`),
   one per condition in §4.8: a fist, a hand behind the body, fast motion, a held
   object, low light, a second person, a pan, hand shake, a walk with parallax, a
   locked-off shot. The runner skips them and prints that it did. See
   `owner/README.md` for how to fill one.

**Labels.** Fingertip and matte labels exist **only where a person clicked them**, and
none have been clicked yet: the builder tried to label fingertips by eye on zoomed,
gridded frames and stopped, because on these clips (motion blur, a foreshortened
pointing finger, index and thumb hard to tell apart) a by-eye label is uncertain by
about 1 % of the frame width — half the 2 % gate — and a gate read against labels that
noisy says little. So today:

| Measured now | Not measured until labels exist |
|---|---|
| share of frames `measured`, per clip and provider | fingertip error (fraction of width), gate ≤ 2 % |
| false finds on the empty clip | matte IoU, gate ≥ 0.90 |
| seconds of analysis per second of footage; load ms; peak GB | |
| matte stability (median IoU of each frame with the next) and the two mattes' agreement — **neither is accuracy** | |
| cuts found against the cuts checked by eye (`held-camera`: one, at 2500 ms; `no-person`: none) | |

The scorer itself is exact and tested without a model in `bun run check`
(`test/scripts/track-score.test.ts`): a label on the prediction scores 0, an error is a
fraction of the frame **width** in both axes, an `unresolved` frame is a miss and never
an error of 0, a polygon covering a mask is IoU 1.

## Labelling

Open `label.html` in a browser, pick a clip, step to a frame, click: wrist then index
fingertip (point mode), round the person then "close mask" (mask mode), "cut here" at
the first frame of a new shot. Paste the JSON it shows into that case's `"labels"`.
§4.8 asks for fingertip and wrist on 20 frames, a mask on 5, per clip — about two hours
for ten clips. With 200 points and 50 masks, two providers within each other's error
are a tie; the result is read with its n (§8).

Clips stay under 5 MB each in git (plan 07 E6); `cases.json` holds each sha256 so a
swapped file fails loudly. Licences: CC BY-SA 4.0 clips (`wave`, `nsl-*`, `juggling`)
are redistributed here under the same licence, with the attribution in `cases.json`;
`held-camera` is a Voice of America work, public domain in the US per its Commons page (which also marks it "license review needed" — drop it if that review fails); `no-person` is generated.
