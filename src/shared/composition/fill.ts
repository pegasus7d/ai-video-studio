/**
 * A picture of another shape than its frame (report youtube-look §1.6) — a supplied 4:3
 * photo in a 16:9 film, a landscape still in a Short — is drawn whole, `contain`, over a
 * blurred cover of itself, instead of cropped to its middle.
 *
 * Markup: `<img class="bg" hidden>` then the sharp `<img>`, same `src`. The page decides
 * once each picture is decoded, before the first frame (`window.__loading`), so a seek
 * still fully decides a frame. A picture within 2 % of its frame's shape (FLUX's 1088
 * for 1080) is left as it was. A picture that does not load is left to the renderer's
 * own missing-asset check.
 */
export const FILL_SCRIPT = `
      (window.__loading = window.__loading || []).push(Promise.all([...document.querySelectorAll("img.bg[hidden]")].map(async (bg) => {
        const pic = bg.nextElementSibling, box = bg.parentElement;
        await pic.decode().catch(() => undefined);
        if (!(pic.naturalWidth > 0) || !(box.offsetHeight > 0)) return;
        const r = (pic.naturalWidth / pic.naturalHeight) / (box.offsetWidth / box.offsetHeight);
        if (Math.abs(r - 1) > 0.02) { bg.hidden = false; pic.style.objectFit = "contain"; }
      })));`;

/** The blurred layer: darker, and scaled so its blurred edge stays outside the frame. */
export const FILL_BG_CSS = "filter: blur(24px) brightness(.7); transform: scale(1.1); object-fit: cover;";
