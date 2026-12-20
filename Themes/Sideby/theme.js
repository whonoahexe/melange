// Sideby: flowing lyrics.
//
// Two things Spotify's synced lyrics do that make them feel rigid, and the fix for each:
//
// 1. Scrolling. Spotify calls scrollIntoView({ behavior: "smooth" }) on the active
//    line, moving the whole list as one block. We make that scroll instant, then
//    play it back per line: every visible line starts where it was and springs into
//    its new place, each a little after the one above, so the text flows.
//
// 2. Line changes. Past, active and upcoming lines are three different React
//    components, so when the song moves on React replaces the line's element rather
//    than restyling it. A new element has no "before", so CSS transitions never run
//    and the colour, glow, blur and size snap. We watch for the new active line and
//    animate it (and the line just sung) out of its previous look.
//
// All timing, springs and state values come from user.css (section 13), so lyric
// motion is tuned in one place.
//
// NOTE: the class names are hashed and tied to this Spotify build. If they change,
// this quietly does nothing and Spotify's own behaviour takes over again.
(function sidebyLyrics() {
  const LINE = "MFEBmMwUCW5Qmg8VwGim";
  const ACTIVE = "xp5WpqjB3u9hFHWKn2aE";
  const PAST = "NToFVceZLenbhmfcDb3s";
  const FALLBACK_SPRING = "cubic-bezier(0.34, 1.3, 0.64, 1)";
  const FALLBACK_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

  if (window.__sidebyLyrics) return;
  window.__sidebyLyrics = true;

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const supportsLinear = CSS.supports("transition-timing-function", "linear(0, 1)");
  const nativeScrollIntoView = Element.prototype.scrollIntoView;

  // ---- tokens from user.css ------------------------------------------------
  function tokens() {
    const css = getComputedStyle(document.documentElement);
    const raw = (name) => css.getPropertyValue(name).trim();
    const num = (name, fallback) => {
      const v = parseFloat(raw(name));
      return Number.isFinite(v) ? v : fallback;
    };
    const curve = (name, fallback) => {
      const v = raw(name);
      return supportsLinear && v.startsWith("linear(") ? v : fallback;
    };
    return {
      flowDuration: num("--sb-lyric-flow", 1300),
      flowStagger: num("--sb-lyric-flow-stagger", 45),
      flowSteps: num("--sb-lyric-flow-steps", 10),
      flowEasing: curve("--sb-lyric-flow-spring", FALLBACK_SPRING),
      spring: curve("--sb-spring", FALLBACK_SPRING),
      springDuration: num("--sb-lyric-spring", 1900),
      fadeDuration: num("--sb-lyric-fade", 1000),
      ease: raw("--sb-ease") || FALLBACK_EASE,
      scale: num("--sb-lyric-scale", 0.92),
      drop: raw("--sb-lyric-drop") || "0.8em",
      next: { opacity: num("--sb-ly-next-opacity", 0.55), blur: raw("--sb-ly-next-blur") || "0.6px" },
      rest: { opacity: num("--sb-ly-rest-opacity", 0.32), blur: raw("--sb-ly-rest-blur") || "2px" },
    };
  }

  const isLine = (el) => el && el.nodeType === 1 && el.classList.contains(LINE);

  function toPx(length, el) {
    const v = parseFloat(length) || 0;
    return length.endsWith("em") ? v * parseFloat(getComputedStyle(el).fontSize) : v;
  }

  // ---- 1. scroll flow --------------------------------------------------------
  function scrollParent(el) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === "auto" || oy === "scroll" || oy === "overlay") && p.scrollHeight > p.clientHeight) return p;
    }
    return null;
  }

  // Where a line is mid-flow, so a new scroll continues from there instead of jumping
  function currentOffset(line) {
    const t = getComputedStyle(line).translate;
    if (!t || t === "none") return 0;
    const parts = t.split(" ");
    return parts.length > 1 ? parseFloat(parts[1]) || 0 : 0;
  }

  function flow(line, options) {
    const scroller = scrollParent(line);
    if (!scroller) return false;

    const before = scroller.scrollTop;
    const lines = Array.from(scroller.getElementsByClassName(LINE));
    const carried = lines.map(currentOffset);
    lines.forEach((l) => l.getAnimations().forEach((a) => a.id === "sb-flow" && a.cancel()));

    nativeScrollIntoView.call(line, { ...options, behavior: "instant" });
    const delta = scroller.scrollTop - before;
    if (Math.abs(delta) < 1 && carried.every((c) => Math.abs(c) < 1)) return true;

    const t = tokens();
    const view = scroller.getBoundingClientRect();
    const margin = Math.abs(delta) + view.height * 0.25;
    let anchor = lines.findIndex((l) => l.classList.contains(ACTIVE));
    if (anchor < 0) anchor = lines.indexOf(line);

    lines.forEach((l, i) => {
      const from = delta + carried[i];
      if (Math.abs(from) < 0.5) return;
      const r = l.getBoundingClientRect();
      if (r.bottom < view.top - margin || r.top > view.bottom + margin) return;
      // Lines above the active one lead; the active line and those below trail in a cascade
      const step = Math.max(0, Math.min(t.flowSteps, i - anchor + 1));
      const anim = l.animate(
        [{ translate: `0 ${from}px` }, { translate: "0 0" }],
        { duration: t.flowDuration, easing: t.flowEasing, delay: step * t.flowStagger, fill: "backwards" }
      );
      anim.id = "sb-flow";
    });
    return true;
  }

  Element.prototype.scrollIntoView = function (options) {
    try {
      if (
        options && typeof options === "object" && options.behavior === "smooth" &&
        isLine(this) && !reducedMotion.matches && document.visibilityState === "visible" &&
        flow(this, options)
      ) return;
    } catch (err) {
      console.warn("[Sideby] lyrics flow failed, falling back", err);
    }
    return nativeScrollIntoView.apply(this, arguments);
  };

  // ---- 2. line changes -------------------------------------------------------
  // Each animation only gives a starting keyframe (offset 0): it ends on whatever
  // user.css says the line's new state is, so CSS stays the source of truth.
  function play(el, look, t) {
    const { transform, ...paint } = look;
    el.getAnimations().forEach((a) => (a.id === "sb-enter-paint" || a.id === "sb-enter-move") && a.cancel());
    const p = el.animate([{ offset: 0, ...paint }], { duration: t.fadeDuration, easing: t.ease });
    p.id = "sb-enter-paint";
    const m = el.animate([{ offset: 0, transform }], { duration: t.springDuration, easing: t.spring });
    m.id = "sb-enter-move";
  }

  function lineChanged(active, added) {
    const t = tokens();
    const prev = active.previousElementSibling;
    const next = active.nextElementSibling;
    // A normal advance replaces both the new active line and the one just sung.
    // Anything else (a seek, opening the view) starts from the far-away look.
    const advanced = isLine(prev) && added.has(prev) && prev.classList.contains(PAST);
    const was = advanced ? t.next : t.rest;
    const activeStyle = getComputedStyle(active);

    // Read everything before starting any animation, so no read sees a half-applied one
    const inactiveColor = isLine(next) ? getComputedStyle(next).color : null;
    const activeLook = {
      opacity: "1",
      filter: "blur(0px)",
      color: activeStyle.color,
      textShadow: activeStyle.textShadow,
      transform: "translateY(0px) scale(1)",
    };

    const enter = {
      opacity: String(was.opacity),
      filter: `blur(${was.blur})`,
      textShadow: "none",
      transform: `translateY(${toPx(t.drop, active)}px) scale(${t.scale})`,
    };
    if (inactiveColor) enter.color = inactiveColor;
    play(active, enter, t);

    // The line just sung leaves from the active look: colour, glow and size ease away
    if (advanced) play(prev, activeLook, t);
  }

  const observer = new MutationObserver((records) => {
    if (reducedMotion.matches) return;
    let added = null;
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (isLine(n)) (added ||= new Set()).add(n);
      }
    }
    if (!added) return;
    try {
      for (const el of added) if (el.classList.contains(ACTIVE)) lineChanged(el, added);
    } catch (err) {
      console.warn("[Sideby] lyrics line animation failed", err);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
})();
