/**
 * What every page loads first: anime.js (MIT), then our timeline wrapper over it
 * (`compositions/runtime/timeline.js`, ADR 0027). `stage.ts` vendors both beside the page.
 */
export const RUNTIME_SCRIPTS = `<script src="vendor/anime.umd.min.js"></script><script src="vendor/timeline.js"></script>`;
