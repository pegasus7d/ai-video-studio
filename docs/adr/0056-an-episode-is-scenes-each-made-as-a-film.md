# 0056 An episode is a plan of scenes, each made as a film of its own, then joined

Status: accepted (owner, 2026-12-28: "create this workflow and add the feature in workflow in the app"). Extends ADR 0045, 0049, 0052, 0053, 0054 and 0055; replaces none of them.

Decision: the way Episode 1 was made by hand is a feature. An episode is one file, `episodes/<id>/episode.yaml`: its scenes, and in each scene a table of shots. Each scene is an ordinary run of one profile, `episode`. The finished scenes are cut together: hook, series intro, title card, story, riddle, the viewer's answer, end screen.

- **A scene is a run, not a node.** The recipe graph is what happens to one film, and every node of it is made in one go, on one Mac, over hours. A scene per run keeps the graph as it is, stops after a bad scene before the next one is paid for, and brings `avs timeline`, `trace` and `redo` with it. In the Workflow panel the scenes and the join are the steps of the Episode tab.
- **The plan is the shot list; no model writes it.** `episode/scene` turns each row into a shot. The tables people write (`PLAN.md`, `SCENE-<n>.md`) are read by their headings. What cannot be read is said, with its shot, and never guessed: "teasing" is not one of the seven feelings.
- **Three kinds of shot.** TALK: H3 paints it with our recording. ACT: H3 paints it, nobody speaks. STILL: a slow move over the picture, which is free, and a line can be heard over it. H3 opens on the picture itself, where a dialogue film puts characters into a place.
- **Nothing is made twice.** A scene's folder is named by its content: plan, picture bytes, sounds. While that is unchanged the scene is not run at all. When it changes, the run is in the same project, and shots are numbered in tens, so an unchanged line, picture or clip is found again and a new shot in between moves no other. `take` on a shot paints that shot again and nothing else.
- **A character can have more pictures than one** in the series: `pictures: { face: …, garden: … }`, by what each shows. `face` is their approved close-up, and H3 is given it beside a talking shot's own picture. Nothing else reads the names yet; a shot names the file. Series without the field are unchanged.
- **One way to change it.** The panel, the chat, `avs episode say` and `edit` and the director's `edit_episode` all send the same ops to `changeEpisode`: all are kept, or none, with the reason.

The checks, each a fault of Episode 1:

| When | Check |
|---|---|
| Before a run | Every picture is there, and somebody looked at it beside the approved close-ups. Approval is of the bytes: a redrawn picture asks again. |
| Before a run | A line that will run over 4 s; a key word that is missing, first or alone; a full stop inside a line; two shots alike in a row. |
| Before painting | `takes/best`: three takes of each line, laid over the scene's bed 15 dB under it, heard by Whisper. A take without the key word is not used. No good take, or none under 4 s, ends the run here. |
| After the render | The `check` stage: sound at -16 LUFS, then a picture that stands still, black, silence and peaks, each with its shot; a sheet with a frame a second. |
| After the render | The picture judge looks at the last frame of each painted shot beside its plan. |
| At the join | The same measurements at -14 LUFS, true peak under -1 dB. A scene with a measured fault is not joined unless somebody says "anyway". |

A measured fault is `wrong`. A model's opinion is `look`: it never stops anything, because the judge was wrong too often to be let (ADR 0036).

Dropped: a node a scene in the graph (above). An episode in the database: a file can be read, compared and kept in git. A face model to compare new pictures with the close-ups: a person looks, and the plan remembers that they did.

Limits: nothing here has painted a real scene yet; it was built and tested with mock tools. The judge sees one frame, so it knows how a shot ends and not how it moves. Pictures are made elsewhere and put into `episodes/<id>/pictures/`. H3's clips are 832x480 and are enlarged by the renderer, unless `finish` is given `comfy/finish` and a GPU server. Joins are straight cuts.
