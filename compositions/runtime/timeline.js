/*
 * The page's timeline (ADR 0028): three verbs in SECONDS over anime.js (MIT, vendored
 * beside this file as anime.umd.min.js). Every composition and every block mount()
 * speaks only this; nothing on a page calls anime.js itself (contractProblems).
 *
 *   timeline.set(targets, { prop: value }, at)
 *   timeline.to(targets, { prop: value, duration, ease }, at)
 *   timeline.fromTo(targets, { prop: from }, { prop: to, duration, ease }, at)
 *   timeline.seek(seconds); timeline.time()
 *
 * Property names and eases are anime.js's own: opacity, x / y (translate, any unit),
 * scale, rotate, filter, color, transform strings; "linear", "outCubic", "inOutQuad".
 *
 * Paused, and a frame is a function of the seeked time alone. One rule is added to
 * anime.js for that: the first `set` of a property on a target is preceded by a set of
 * the value it replaces at 0, because anime.js keeps a lone `set` applied when seeking
 * back before it (probed in Chrome; test/shared/composition-runtime.test.ts).
 */
(function () {
  "use strict";
  var MS = 1000;
  window.__timeline = function () {
    var tl = anime.createTimeline({ autoplay: false });
    var pinned = new Map(); // target -> Set of property names already pinned
    var targetsOf = function (t) {
      if (typeof t === "string") return Array.prototype.slice.call(document.querySelectorAll(t));
      return Array.isArray(t) ? t.reduce(function (all, x) { return all.concat(targetsOf(x)); }, []) : [t];
    };
    var pin = function (targets, vars) {
      targetsOf(targets).forEach(function (el) {
        var seen = pinned.get(el) || new Set();
        pinned.set(el, seen);
        var was = {};
        var any = false;
        Object.keys(vars).forEach(function (k) {
          if (seen.has(k)) return;
          seen.add(k);
          was[k] = anime.utils.get(el, k);
          any = true;
        });
        if (any) tl.set(el, was, 0);
      });
    };
    // Already decided from 0 on: a fromTo shows its from-values before it starts, and a set at 0 is the start.
    var mark = function (targets, vars) {
      targetsOf(targets).forEach(function (el) {
        var seen = pinned.get(el) || new Set();
        pinned.set(el, seen);
        Object.keys(vars).forEach(function (k) { seen.add(k); });
      });
    };
    var own = function (vars) {
      var out = {};
      Object.keys(vars).forEach(function (k) { if (k !== "duration" && k !== "ease") out[k] = vars[k]; });
      return out;
    };
    // A tween's own keys: everything but its duration (seconds) and ease.
    var params = function (vars, from) {
      var out = {};
      Object.keys(vars).forEach(function (k) {
        if (k === "duration" || k === "ease") return;
        out[k] = from !== undefined && k in from ? [from[k], vars[k]] : vars[k];
      });
      if (from !== undefined) Object.keys(from).forEach(function (k) { if (!(k in out)) out[k] = [from[k], from[k]]; });
      out.duration = Math.max(1, Math.round((vars.duration || 0) * MS));
      out.ease = vars.ease || "linear";
      return out;
    };
    var api = {
      set: function (targets, vars, at) {
        // A set at 0 is the value before anything else: nothing to undo, and a pin beside it would race it.
        if (at > 0) pin(targets, vars); else mark(targets, vars);
        tl.set(targets, vars, Math.round(at * MS));
        return api;
      },
      to: function (targets, vars, at) {
        pin(targets, own(vars));
        tl.add(targets, params(vars), Math.round(at * MS));
        return api;
      },
      // From-values show before `at`; each from-only key is held for the tween.
      fromTo: function (targets, from, vars, at) {
        mark(targets, from);
        tl.add(targets, params(vars, from), Math.round(at * MS));
        return api;
      },
      seek: function (seconds) { tl.seek(seconds * MS); return api; },
      time: function () { return tl.currentTime / MS; },
    };
    return api;
  };
})();
