function tvIcon(name) {
  const thumbs =
    "M7 10l5-7c2 0 2 2 2 3l-1 4h6c2 0 3 1 2 4l-2 6H9l-2-1z M3 10h4v10H3z";
  const icons = {
    play: "M6 3l15 9-15 9z",
    pause: "M6 4h4v16H6z M14 4h4v16h-4z",
    back: "M20 12H3m7-8-8 8 8 8",
    restart: "M3 8a10 10 0 1 1-1 5M3 3v5h5",
    next: "M4 4l13 8-13 8z M21 4v16",
    check: "M3 12l6 6L21 5",
    plus: "M12 2v20M2 12h20",
    episodes: "M4 3h15M2 7h17M3 11h18v10H3z",
    audio: "M2 3h20v14h-3v5l-7-5H2z M5 8h6m3 0h5M5 12h3m3 0h8",
    info: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M12 11v6m0-10v1",
    like: thumbs,
    dislike: thumbs,
    love: "M15 3l3 1-1 4h3c2 0 3 1 2 4l-1 4 M6 12l5-7c2 0 2 2 2 3l-1 4h5c2 0 2 2 2 3l-2 6H8l-2-1z M2 12h4v9H2z",
    settings:
      "M10 2h4l.6 2.8 2 .9 2.5-1.2 2 3.4-2 1.9.2 2.4 2.2 1.7-1.6 3.7-2.8-.6-1.9 1.5-.2 2.9h-4l-.7-2.7-2-.9-2.5 1.1-2-3.4 2.1-1.9-.1-2.4-2.2-1.7 1.6-3.7 2.8.7 1.9-1.5z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const solid = ["play", "pause"].includes(name);
  path.setAttribute("d", icons[name]);
  path.setAttribute("fill", solid ? "currentColor" : "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", solid ? "1" : "1.65");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  if (name === "dislike") path.setAttribute("transform", "rotate(180 12 12)");
  svg.append(path);
  if (name === "restart") {
    const triangle = document.createElementNS(svg.namespaceURI, "path");
    triangle.setAttribute("d", "M10 7.5l6.5 4.5-6.5 4.5z");
    triangle.setAttribute("fill", "currentColor");
    svg.append(triangle);
  }
  return svg;
}

const audioRequestKey = "lounge-open-audio";
function requestPlayerAudio(href) {
  const id =
    href && new URL(href, location.href).pathname.match(/^\/watch\/(\d+)/)?.[1];
  if (id)
    sessionStorage.setItem(
      audioRequestKey,
      JSON.stringify({ id, time: Date.now() }),
    );
}

function createWatchControls({ node, button, focus }) {
  const q = (s, root = document) => root.querySelector(s);
  let hud,
    video,
    route = "",
    tick = 0,
    showUntil = 0,
    panelMode = "",
    panel,
    caption,
    subtitle,
    next,
    play,
    seek,
    elapsed,
    remaining,
    quick,
    settings,
    other,
    previousFocus,
    audioFromOverview = false,
    shownPaused,
    presetSig = "",
    trackSig = "",
    episodic = false;
  const watchId = () => location.pathname.match(/^\/watch\/(\d+)/)?.[1];
  function player() {
    try {
      const manager =
        window.netflix?.appContext?.state?.playerApp?.getAPI()?.videoPlayer;
      const sessions = manager?.getAllPlayerSessionIds() || [];
      const session = sessions.findLast(id => String(id).startsWith("watch-")) || sessions.at(-1);
      return manager?.getVideoPlayerBySessionId(session);
    } catch {
      return null;
    }
  }
  const clock = (sec) => {
    const n = Math.max(0, Math.floor(sec || 0)),
      h = Math.floor(n / 3600);
    return (
      (h ? h + ":" : "") +
      String(Math.floor(n / 60) % 60).padStart(2, "0") +
      ":" +
      String(n % 60).padStart(2, "0")
    );
  };
  function timeline(api) {
    // The Netflix session clock accounts for offsets in the underlying media.
    const duration = api?.getDuration?.() / 1000;
    const time = api?.getCurrentTime?.() / 1000;
    return {
      duration: duration > 0 ? duration : video.duration,
      time: Number.isFinite(time) ? time : video.currentTime,
    };
  }
  function setTime(seconds) {
    if (!video) return;
    const api = player(),
      { duration } = timeline(api);
    if (!Number.isFinite(duration)) return;
    seconds = Math.max(0, Math.min(duration, seconds));
    if (api?.seek) api.seek(Math.round(seconds * 1000));
    else video.currentTime = seconds;
    reveal();
  }
  let scrub, strip, backdrop;
  const stillSeek = matchMedia("(prefers-reduced-motion: reduce)");
  function discardScrub() {
    if (!scrub) return;
    for (const frame of scrub.frames.values()) if (frame.url) URL.revokeObjectURL(frame.url);
    scrub = null;
    delete hud.dataset.scrubbing;
    delete hud.dataset.scrubFromHidden;
    video.removeEventListener("play", freezeScrub);
    video.removeEventListener("playing", freezeScrub);
    strip.replaceChildren();
    backdrop.removeAttribute("src");
  }
  function finishScrub(commit) {
    const {target, resume} = scrub;
    discardScrub();
    if (commit) setTime(target);
    if (resume) {
      const api = player();
      if (api?.play) api.play(); else video.play().catch(()=>{});
    }
    reveal();
    focus(play);
    sync();
  }
  // A buffering player can start again after the initial pause request.
  function freezeScrub() {
    if (!scrub || !video) return;
    const api = player();
    if (video.paused && !api?.isPlaying?.()) return;
    api?.pause?.();
    if (!video.paused) video.pause();
  }
  function beginScrub(fromHidden) {
    if (scrub) return true;
    const api = player(), {duration,time} = timeline(api);
    if (!Number.isFinite(duration) || duration <= 0) return false;
    scrub = {target:time, duration, resume:!video.paused || api?.isPaused?.() === false, frames:new Map(), key:""};
    video.addEventListener("play", freezeScrub);
    video.addEventListener("playing", freezeScrub);
    freezeScrub();
    hud.toggleAttribute("data-scrub-from-hidden", fromHidden);
    hud.dataset.scrubbing = "";
    focus(strip);
    return true;
  }
  function renderStrip() {
    const state = scrub;
    if (!state) return;
    const {target,duration,frames} = state;
    const selected = Math.min(Math.floor(target/10)*10, duration);
    // Keep one offscreen frame per edge for single-step slides.
    const radius = stillSeek.matches ? 2 : 3;
    if (strip.dataset.center !== String(selected) || !strip.childElementCount) {
      // Reuse decoded thumbnails, including any frames still loading. Keep
      // the focus outline stationary and only move the film underneath it.
      const previous = Number(strip.dataset.center);
      const existing = new Map(Array.from(strip.children, cell => [cell.dataset.time, cell]));
      const anchor = existing.get(String(selected));
      const start = anchor && !stillSeek.matches && Math.abs(previous-selected) === 10
        ? anchor.getBoundingClientRect().left : null;
      strip.dataset.center = String(selected);
      strip.setAttribute("aria-valuenow", String(target));
      strip.setAttribute("aria-valuetext", clock(target)+" of "+clock(duration));
      strip.setAttribute("aria-valuemax",String(duration));
      const cells=[];
      for (let i=-radius;i<=radius;i++) {
        const t=selected+i*10, cell=existing.get(String(t)) || node("div","","tv-seek-cell");
        cell.classList.toggle("selected", i===0);
        if (t>=0 && t<=duration) {
          cell.dataset.time=String(t);
          if (!cell.childElementCount) cell.append(node("span",clock(t)));
        } else cell.style.visibility="hidden";
        cells.push(cell);
      }
      for (const cell of strip.children) cell.slide?.cancel();
      strip.replaceChildren(...cells);
      if (start !== null) {
        const dx = start - anchor.getBoundingClientRect().left;
        for (const cell of cells) {
          cell.slide = cell.animate(
            [{translate:dx+"px 0"}, {translate:"0 0"}],
            {duration:155, easing:"cubic-bezier(.18,.72,.22,1)"},
          );
        }
      }
    }
    const api=player();
    for (const cell of strip.children) {
      if (!cell.hasAttribute("data-time")) continue;
      const time=Number(cell.dataset.time);
      const paint=url=>{
        if (cell.isConnected && !cell.querySelector("img")) {
          const img=node("img"); img.alt=""; img.src=url; cell.append(img);
        }
        if (scrub===state && strip.dataset.center===String(time) && backdrop.getAttribute("src")!==url) backdrop.src=url;
      };
      let frame=frames.get(time);
      if (frame?.url) {paint(frame.url); continue;}
      if (!api?.getTrickPlayFrame || frame?.pending || (frame && performance.now()-frame.tried<700)) continue;
      frame={pending:true,tried:performance.now()};
      frames.set(time,frame);
      Promise.resolve().then(()=>api.getTrickPlayFrame(time*1000)).then(result=>{
        if (scrub!==state || frames.get(time)!==frame) return;
        const data=result?.image;
        if (!(data instanceof Blob || ArrayBuffer.isView(data) || data instanceof ArrayBuffer)) return;
        frame.url=URL.createObjectURL(data instanceof Blob ? data : new Blob([data],{type:"image/jpeg"}));
        paint(frame.url);
      }).catch(()=>{}).finally(()=>{frame.pending=false;});
    }
    for (const [time,frame] of frames) if (Math.abs(time-selected)>radius*10) {
      if (frame.url) URL.revokeObjectURL(frame.url);
      frames.delete(time);
    }
    setText(elapsed,clock(target));
    setText(remaining,clock(duration));
    seek.style.setProperty("--played",(100*target/duration)+"%");
  }
  function stepScrub(key,repeat,fromHidden = false) {
    if (!beginScrub(fromHidden)) return;
    const now=performance.now(), dir=key==="ArrowRight" ? 1 : -1;
    if (!repeat || scrub.key!==key) {
      scrub.key=key; scrub.started=now;
      scrub.base=(dir>0 ? Math.floor(scrub.target/10) : Math.ceil(scrub.target/10))*10;
    }
    const seconds=(now-scrub.started)/1000;
    // Ten-second taps; a four-second uninterrupted hold advances sixty frames.
    const steps=1+Math.floor(5*Math.max(0,seconds-.35)+3.55*Math.max(0,seconds-.6)**2);
    scrub.target=Math.max(0,Math.min(scrub.duration,scrub.base+dir*steps*10));
    renderStrip();
  }
  function release(key) {
    if (scrub?.key!==key) return;
    if (performance.now()-scrub.started>=390) stepScrub(key,true);
    scrub.key="";
  }
  function toggle() {
    const api = player();
    if (video.paused) {
      if (api?.play) api.play();
      else video.play().catch(() => {});
    } else if (api?.pause) api.pause();
    else video.pause();
    reveal();
  }
  function wakeNative() {
    video?.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        clientX: innerWidth / 2,
        clientY: innerHeight * 0.8,
      }),
    );
  }
  function exitPlayer() {
    const dst = q(
      '[data-uia="control-back-to-browsing"],.watch-video--back-container button',
    );
    if (dst) dst.click();
    else if (history.length > 1) history.back();
    else location.assign("/browse");
  }
  function nextEpisode() {
    const native = q('[data-uia="control-next"]');
    let id;
    try {
      const api = window.netflix?.appContext?.state?.playerApp?.getAPI?.();
      const episode = api?.getActiveVideoMetadata?.(Number(route));
      episodic ||= Boolean(episode?.isEpisodic?.());
      id = episode?.getNextEpisode?.()?.getId?.();
    } catch {
      // The native control can be ready before playback metadata is available.
    }
    const target = /^\d+$/.test(id) && Number(id) > 0 && String(id) !== route ? id : null;
    return { native, target };
  }
  function playNextEpisode() {
    const { native, target } = nextEpisode();
    if (native) {
      if (!native.matches(':disabled,[aria-disabled="true"]')) native.click();
    } else if (target) location.assign("/watch/" + target);
  }
  function createOptions() {
    const tools = node("div", "", "tv-watch-options");
    iconButton(tools, "Back", "back", exitPlayer);
    iconButton(tools, "Play from beginning", "restart", () => setTime(0));
    next = iconButton(tools, "Next episode", "next", playNextEpisode);
    const label = node("span", "OPTIONS");
    label.setAttribute("aria-hidden", "true");
    tools.append(label);
    let selected;
    function select(element) {
      const action = element?.closest?.("button:enabled");
      const current = tools.contains(action ?? null) ? action : null;
      if (current === selected) return;
      selected?.removeAttribute("data-current");
      selected = current;
      selected?.setAttribute("data-current", "");
      setText(label, selected?.getAttribute("aria-label").toUpperCase() || "OPTIONS");
    }
    for (const event of ["pointerover", "pointermove", "focusin"]) {
      tools.addEventListener(event, e => select(e.target));
    }
    tools.addEventListener("pointerleave", () => select(null));
    tools.addEventListener("focusout", e => select(e.relatedTarget));
    return tools;
  }
  function reveal() {
    if (!hud || hud.hasAttribute("data-postplay")) return;
    delete hud.dataset.dismissed;
    q("[data-tv-prompt-dismissed]")?.removeAttribute("data-tv-prompt-dismissed");
    if (hud.hidden) wakeNative();
    hud.inert = false;
    hud.hidden = false;
    showUntil = Date.now() + 4200;
  }
  function back() {
    if (!hud || !watchId()) return false;
    if (scrub) { finishScrub(false); return true; }
    if (panelMode) {
      closePanel();
      return true;
    }
    const {skip, credits} = playbackPrompts();
    if (!hud.hidden || skip || credits) {
      credits?.click();
      skip?.setAttribute("data-tv-prompt-dismissed", "");
      hud.dataset.dismissed = "";
      hud.inert = true;
      hud.hidden = true;
      showUntil = 0;
      return true;
    }
    exitPlayer();
    return true;
  }
  function iconButton(parent, name, icon, fn) {
    const b = button("", fn, parent);
    b.append(tvIcon(icon));
    b.setAttribute("aria-label", name);
    if (!parent.classList.contains("tv-watch-options")) b.title = name;
    return b;
  }
  function setText(el, value) {
    if (el.textContent !== value) el.textContent = value;
  }
  function tracks() {
    const api = player();
    if (!api?.getAudioTrackList) return null;
    try {
      return {
        api,
        audio: api.getAudioTrackList() || [],
        subs: (api.getTextTrackList() || []).filter(
          (x) => !x.isForcedNarrative,
        ),
        a: api.getAudioTrack()?.trackId,
        s: api.getTextTrack()?.trackId,
      };
    } catch {
      return null;
    }
  }
  function configure(t, a, s) {
    if (a && a.trackId !== t.a) t.api.setAudioTrack(a);
    if (s && s.trackId !== t.s) t.api.setTextTrack(s);
    presetSig = "";
    trackSig = "";
    reveal();
  }
  function closePanel() {
    if (audioFromOverview) {
      audioFromOverview = false;
      exitPlayer();
      return;
    }
    panelMode = "";
    panel.inert = true;
    panel.hidden = true;
    trackSig = "";
    reveal();
    focus(
      hud.contains(previousFocus) && !panel.contains(previousFocus)
        ? previousFocus
        : play,
    );
  }
  function openPanel(which) {
    reveal();
    previousFocus = document.activeElement;
    panelMode = which;
    panel.inert = false;
    panel.hidden = false;
    trackSig = "";
    renderPanel(true);
  }
  function renderPanel(initial = false) {
    if (!panelMode) return;
    const t = tracks();
    const key =
      panelMode +
      "|" +
      (panelMode === "speed"
        ? video.playbackRate
        : JSON.stringify([
            t?.audio.map((x) => x.trackId),
            t?.subs.map((x) => x.trackId),
            t?.a,
            t?.s,
          ]));
    if (key === trackSig && !initial) return;
    trackSig = key;
    const prev = document.activeElement?.dataset.choice;
    panel.replaceChildren();
    const head = node("header");
    head.append(
      node(
        "h2",
        panelMode === "speed" ? "Playback speed" : "Audio & Subtitles",
      ),
    );
    iconButton(head, "Back", "back", closePanel);
    panel.append(head);
    function group(label, options, active, apply) {
      const group = node("div", "", "tv-track-group");
      group.append(node("h3", label));
      panel.append(group);
      for (const [index, opt] of options.entries()) {
        const b = button(opt.displayName, () => apply(opt), group);
        b.dataset.choice = label + "-" + index;
        b.setAttribute("aria-pressed", String(opt.trackId === active));
      }
    }
    if (panelMode === "speed") {
      group(
        "Speed",
        [0.5, 0.75, 1, 1.25, 1.5].map((n) => ({
          trackId: n,
          displayName: n === 1 ? "1× (Normal)" : n + "×",
        })),
        video.playbackRate,
        (opt) => {
          video.playbackRate = opt.trackId;
          renderPanel();
        },
      );
    } else if (t && (t.audio.length || t.subs.length)) {
      group("Audio", t.audio, t.a, (opt) => configure(t, opt, null));
      group("Subtitles", t.subs, t.s, (opt) => configure(t, null, opt));
    } else panel.append(node("p", "Loading available languages…"));
    const restore = Array.from(panel.querySelectorAll("[data-choice]")).find(
      (b) => b.dataset.choice === prev,
    );
    if (initial || prev || !panel.contains(document.activeElement))
      focus(restore || q("[aria-pressed=true]", panel) || q("button", panel));
  }
  function renderPresets() {
    const t = tracks();
    if (!t) return;
    const key = JSON.stringify([
      t.a,
      t.s,
      t.audio.map((x) => x.trackId),
      t.subs.map((x) => x.trackId),
    ]);
    if (key === presetSig) return;
    presetSig = key;
    const activeIndex = Array.from(quick.children).indexOf(
      document.activeElement,
    );
    quick.replaceChildren();
    const lang = (
      document.documentElement.lang ||
      navigator.language ||
      "en"
    ).split("-")[0];
    const local = t.audio.find((x) => x.bcp47?.split("-")[0] === lang);
    const original =
      t.audio.find((x) => /\[original\]/i.test(x.displayName)) ||
      t.audio.find((x) => x.trackId === t.a) ||
      t.audio[0];
    const off = t.subs.find((x) => x.isNoneTrack),
      sub =
        t.subs.find((x) => x.bcp47?.split("-")[0] === lang) ||
        t.subs.find((x) => x.trackId === t.s && !x.isNoneTrack);
    const seen = new Set();
    for (const [a, s] of [
      [local || original, off],
      [original, sub],
      [local, sub],
    ]) {
      if (!a || !s) continue;
      const k = a.trackId + "/" + s.trackId;
      if (seen.has(k)) continue;
      seen.add(k);
      const b = button(
        a.displayName + (s.isNoneTrack ? "" : " with Subtitles"),
        () => configure(t, a, s),
        quick,
      );
      const active = t.a === a.trackId && t.s === s.trackId;
      b.setAttribute("aria-pressed", String(active));
      if (active) b.prepend(tvIcon("check"));
    }
    if (activeIndex >= 0) focus(quick.children[activeIndex] || other);
  }
  const promptSelectors = {
    skip: '[data-uia="player-skip-intro"],[data-uia="player-skip-recap"]',
    credits: '[data-uia="watch-credits-seamless-button"],[data-uia$="+watch-credits"]',
    upcoming: '[data-uia^="next-episode-seamless-button"],[data-uia$="+next-episode"]',
  };
  const promptSelector = Object.values(promptSelectors).join(",");
  function markPrompt(native) {
    const action = native.closest("button,[role=button]") || q("button,[role=button]", native);
    if (!action) return;
    for (const [kind, selector] of Object.entries(promptSelectors)) {
      if (native.matches(selector)) {
        action.dataset.tvPrompt = kind;
        return;
      }
    }
  }
  // Mark native controls in the insertion microtask, before their first paint.
  const promptChanges = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "attributes") {
        if (record.target.matches(promptSelector)) markPrompt(record.target);
        else delete record.target.dataset.tvPrompt;
        continue;
      }
      for (const el of record.addedNodes) {
        if (el.nodeType !== 1 || el.closest("[data-tv-ui]")) continue;
        const owner = el.closest(promptSelector);
        if (owner) markPrompt(owner);
        if (el.childElementCount) el.querySelectorAll(promptSelector).forEach(markPrompt);
      }
    }
  });
  function playbackPrompts() {
    const result = {};
    for (const action of document.querySelectorAll("[data-tv-prompt]")) {
      if (action.disabled || action.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true]')) continue;
      if (action.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})) result[action.dataset.tvPrompt] ??= action;
    }
    return result;
  }
  function sync() {
    if (!hud) return;
    if (!video?.isConnected || route !== watchId()) {
      attach();
      return;
    }
    const { duration: dur, time } = timeline(player());
    const title = q('[data-uia="video-title"]');
    if (title) {
      const chunks = [...title.children]
        .map((el) => el.textContent.trim())
        .filter(Boolean);
      setText(caption, chunks[0] || title.textContent.trim());
      setText(subtitle, chunks.slice(1).join(" "));
    }
    const { native, target } = nextEpisode();
    episodic ||= Boolean(native || target || /\bE(?:pisode\s*)?\d+\b/i.test(subtitle.textContent));
    next.hidden = !episodic;
    next.disabled = native ? native.matches(':disabled,[aria-disabled="true"]') : !target;
    if (audioFromOverview && !video.paused) {
      const api = player();
      if (api?.pause) api.pause();
      else video.pause();
    }
    if (shownPaused !== video.paused) {
      shownPaused = video.paused;
      const label = shownPaused ? "Play" : "Pause";
      play.replaceChildren(tvIcon(shownPaused ? "play" : "pause"));
      play.setAttribute("aria-label", label);
      play.title = label;
      if (!hud.hasAttribute("data-dismissed")) reveal();
    }
    if (scrub) { freezeScrub(); renderStrip(); return; }
    const prompts = playbackPrompts();
    const postplay = !panelMode && Boolean(prompts.credits || prompts.upcoming);
    const wasPostplay = hud.hasAttribute("data-postplay");
    hud.toggleAttribute("data-postplay", postplay);
    if (wasPostplay && !postplay && video.paused && !hud.hasAttribute("data-dismissed")) reveal();
    const idle = !panelMode && !video.paused && Date.now() > showUntil;
    if (postplay || (idle && !q(".tv-watch-options button[data-current]:enabled", hud))) {
      hud.inert = true;
      hud.hidden = true;
      return;
    }
    if (hud.hidden) return;
    if (Number.isFinite(dur)) {
      seek.max = String(Math.ceil(dur));
      seek.value = String(time);
      seek.style.setProperty(
        "--played",
        Math.min(100, (100 * time) / dur) + "%",
      );
      seek.setAttribute("aria-valuetext", clock(time) + " of " + clock(dur));
      setText(remaining, clock(dur - time));
    }
    setText(elapsed, clock(time));
    renderPresets();
    renderPanel();
    if (!panelMode) {
      let intent;
      try {
        intent = JSON.parse(sessionStorage.getItem(audioRequestKey));
      } catch {}
      if (intent) {
        sessionStorage.removeItem(audioRequestKey);
        if (intent.id === route && Date.now() - intent.time < 60000) {
          audioFromOverview = true;
          openPanel("audio");
        }
      }
    }
  }
  function attach() {
    const id = watchId(),
      v = id && q(".watch-video video, .watch-video--player-view video");
    if (hud && v === video && id === route) return;
    promptChanges.disconnect();
    clearInterval(tick);
    discardScrub();
    hud?.remove();
    hud = null;
    video = null;
    panelMode = "";
    audioFromOverview = false;
    if (!v) return;
    route = id;
    video = v;
    presetSig = "";
    trackSig = "";
    shownPaused = null;
    episodic = false;
    hud = node("section", "", "tv-watch");
    hud.dataset.tvUi = "";
    hud.setAttribute("aria-label", "Playback controls");
    const tools = createOptions();
    const titles = node("div", "", "tv-watch-title");
    caption = node("strong");
    subtitle = node("span");
    titles.append(caption, subtitle);
    const bar = node("div", "", "tv-watch-time");
    play = iconButton(bar, "Play", "play", toggle);
    elapsed = node("span", "0:00");
    seek = node("input");
    seek.type = "range";
    seek.min = "0";
    seek.max = "1";
    seek.step = "1";
    seek.setAttribute("aria-label", "Seek");
    seek.addEventListener("input", () => setTime(Number(seek.value)));
    remaining = node("span", "0:00");
    bar.append(elapsed, seek, remaining);
    const langs = node("div", "", "tv-watch-languages");
    quick = node("div", "", "tv-watch-presets");
    langs.append(quick);
    other = button("Other…", () => openPanel("audio"), langs);
    other.setAttribute("aria-label", "Other audio and subtitle options");
    settings = iconButton(langs, "Playback settings", "settings", () =>
      openPanel("speed"),
    );
    panel = node("section", "", "tv-watch-panel");
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Player options");
    strip=node("div","","tv-seek-strip");
    strip.tabIndex=-1;
    strip.setAttribute("role","slider");
    strip.setAttribute("aria-label","Preview seek position");
    strip.setAttribute("aria-valuemin","0");
    backdrop=node("img","","tv-seek-backdrop");
    backdrop.alt="";
    hud.append(backdrop,strip,tools,titles,bar,langs,panel);
    document.body.append(hud);
    promptChanges.observe(document.body, {childList:true, subtree:true, attributeFilter:["data-uia"]});
    document.querySelectorAll(promptSelector).forEach(markPrompt);
    reveal();
    wakeNative();
    sync();
    tick = setInterval(sync, 300);
  }
  function handle(key, repeat = false) {
    if (!watchId()) return false;
    attach();
    if (!hud) return false;
    if (key === "B" || key === "Escape") return back();
    const hidden = hud.hidden;
    let current = document.activeElement;
    if (!panelMode && !scrub) {
      const {skip, credits, upcoming} = playbackPrompts();
      const confirm = key === "A" || key === "Enter" || key === " ";
      if (credits || upcoming) {
        const preferred = upcoming || credits;
        if (confirm) (current === credits ? credits : preferred).click();
        else if (key === "ArrowLeft") focus(credits || preferred);
        else if (key === "ArrowRight") focus(upcoming || credits);
        else focus(current === credits ? credits : preferred);
        return true;
      }
      if (skip) {
        if (confirm && (current === skip || hidden || !hud.contains(current))) {
          skip.click();
          return true;
        }
        if (key === "ArrowUp" && current !== skip && (hidden || current === play || current === seek || !hud.contains(current))) {
          focus(skip);
          return true;
        }
        if (current === skip && key.startsWith("Arrow")) {
          reveal();
          focus(key === "ArrowUp" ? q(".tv-watch-options button", hud) : play);
          return true;
        }
      }
    }
    reveal();
    if (scrub) {
      if (key==="ArrowRight" || key==="ArrowLeft") stepScrub(key,repeat);
      else if (["A","Enter"," "].includes(key)) finishScrub(true);
      else if (key==="ArrowDown" || key==="ArrowUp") finishScrub(false);
      return true;
    }
    if (!hidden && !panelMode) {
      const selected = q(".tv-watch-options button[data-current]:enabled", hud);
      if (selected && selected !== current) {
        focus(selected);
        current = selected;
      }
      const row = current?.closest(".tv-watch-options");
      if (row && (key === "ArrowLeft" || key === "ArrowRight")) {
        const actions = Array.from(row.querySelectorAll("button:enabled:not([hidden])"));
        const neighbor = actions[actions.indexOf(current) + (key === "ArrowRight" ? 1 : -1)];
        if (neighbor) focus(neighbor);
        return true;
      }
    }
    if (!panelMode && (key==="ArrowRight" || key==="ArrowLeft") &&
        (current===play || current===seek || hidden || !hud.contains(current))) {
      stepScrub(key,repeat,hidden);
      return true;
    }
    if (hidden || !hud.contains(current)) {
      focus(play);
      if ((key === "A" && !hidden) || key === "Enter" || key === " ") toggle();
      return true;
    }
    if (key === " ") {
      toggle();
      return true;
    }
    if (key === "A" || key === "Enter") {
      if (current === seek) toggle();
      else current.click();
      return true;
    }
    return false;
  }
  document.addEventListener(
    "pointermove",
    () => {
      if (hud) reveal();
    },
    { passive: true },
  );
  document.addEventListener(
    "pointerdown",
    () => {
      if (hud) reveal();
    },
    { passive: true },
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab" && hud) reveal();
    },
    true,
  );
  return {
    attach,
    handle,
    release,
    back,
    scope: () => (hud && watchId() ? (panelMode ? panel : hud) : null),
  };
}
