(() => {
  if (self !== top || location.href === "https://netflix-lounge.localhost/startup") return;
  const recovery = location.origin === "https://netflix-lounge.localhost";
  if (
    !recovery &&
    ![
      "https://www.netflix.com",
      "https://netflix.com",
      "https://help.netflix.com",
    ].includes(location.origin)
  )
    return;
  const send = (command) => window.ipc?.postMessage(command);
  const browse = () => send("browse");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (!recovery) {
    window.addEventListener("lounge-opening", () => {
      if (motion.matches) return;
      const film = document.createElement("video");
      film.id = "lounge-opening";
      film.setAttribute("aria-label", "Netflix opening animation");
      film.playsInline = true;
      film.disablePictureInPicture = true;
      const listeners = new AbortController();
      let ending = false;
      function remove() {
        listeners.abort();
        film.remove();
        film.removeAttribute("src");
        film.load();
      }
      function finish() {
        if (ending) return;
        ending = true;
        clearTimeout(watchdog);
        film.pause();
        const deadline = performance.now() + 4500;
        const readySelector = '[data-uia="profile-selector"] button,.profiles-gate-container .profile-link,[data-uia="nav-home"],[data-uia="header-login-link"],input[type="email"],input[name="userLoginId"],form input:not([type="hidden"]),main h1,[role="main"] h1';
        function revealPage() {
          const ready = Array.from(document.querySelectorAll(readySelector)).some(el => el.getClientRects().length);
          if (!ready && performance.now() < deadline) {
            setTimeout(revealPage, 80);
            return;
          }
          if (motion.matches) { remove(); return; }
          const fade = film.animate([{opacity:1},{opacity:0}], {duration:320,easing:"ease-out",fill:"forwards"});
          fade.finished.then(remove, remove);
        }
        requestAnimationFrame(revealPage);
      }
      function skip(e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish();
      }
      for (const type of ["keydown","pointerdown"])
        window.addEventListener(type, skip, {capture:true,signal:listeners.signal});
      film.addEventListener("ended", finish, {once:true});
      film.addEventListener("error", finish, {once:true});
      const watchdog = setTimeout(finish, 7500);
      document.documentElement.append(film);
      film.src = "https://netflix-lounge.localhost/startup.mp4";
      film.play().catch(finish);
    }, {once:true});
    // The host grants the opening only once, even across full-page navigations.
    const requestOpening = () => send("opening:ready");
    if (document.documentElement) requestOpening();
    else {
      const parser = new MutationObserver(() => {
        if (!document.documentElement) return;
        parser.disconnect();
        requestOpening();
      });
      parser.observe(document, {childList:true});
    }
  }
  const interact =
    "a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=menuitem],[tabindex]";
  const editing = (el) =>
    el?.matches(
      "input:not([type=button]):not([type=submit]),textarea,[contenteditable=true]",
    );
  const watching = () => /^\/watch\//.test(location.pathname);
  // A stationary catalogue can give up unused browser caches. Wake on the
  // input itself, before a focus change or preview needs to paint.
  const quietPeriod = 20000;
  let lastActivity = performance.now(), idleTimer = 0, catalogueIdle = false;
  function checkIdle() {
    idleTimer = 0;
    const remaining = quietPeriod - (performance.now() - lastActivity);
    if (remaining > 0) {
      idleTimer = setTimeout(checkIdle, remaining);
    } else if (/^\/(browse|search|games|profiles)(\/|$)/.test(location.pathname) &&
        !Array.from(document.querySelectorAll("video")).some(v => !v.paused && !v.ended)) {
      catalogueIdle = true;
      send("memory:idle");
    }
  }
  function wakeCatalogue() {
    if (catalogueIdle) {
      catalogueIdle = false;
      send("memory:active");
    }
  }
  function activity() {
    lastActivity = performance.now();
    wakeCatalogue();
    if (!idleTimer) idleTimer = setTimeout(checkIdle, quietPeriod);
  }
  // A trailer can outlast the user's idle delay. Keep full resources during
  // playback, then recheck when the trailer ends instead of waiting another
  // entire quiet period. Allow time for a replacement clip to start.
  function mediaChanged(event) {
    if (event.type === "playing") wakeCatalogue();
    if (!catalogueIdle && !idleTimer && !watching()) idleTimer = setTimeout(checkIdle, 1000);
  }
  send("memory:active");
  activity();
  for (const type of ["pointermove", "pointerdown", "keydown", "scroll", "focusin",
    "visibilitychange"]) {
    document.addEventListener(type, activity, {capture: true, passive: true});
  }
  for (const type of ["playing", "pause", "ended", "emptied"])
    document.addEventListener(type, mediaChanged, {capture: true, passive: true});
  window.navigation?.addEventListener("currententrychange", activity);
  let shadow, dialog, menuButton, returnFocus, dock, marked, tv, watchControls;

  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function button(text, action, parent, cls) {
    const el = node("button", text, cls);
    el.type = "button";
    el.addEventListener("click", action);
    parent.append(el);
    return el;
  }
  function hidePanel(restore = true) {
    if (!dialog?.open) return;
    dialog.close();
    dialog.inert = true;
    if (restore && returnFocus?.isConnected)
      returnFocus.focus({ preventScroll: true });
  }
  function openPanel(name) {
    if (!dialog) return;
    if (name === "search" && tv?.openSearch()) {
      hidePanel(false);
      return;
    }
    if (name === "search" && dock) {
      hidePanel(false);
      focus(dock.querySelector("input"));
      return;
    }
    if (!dialog.open) returnFocus = document.activeElement;
    dialog.replaceChildren();
    const top = node("header");
    const heading = node(
      "h1",
      name === "search" ? "Search Netflix" : name === "settings" ? "Settings" : "Lounge for Netflix",
    );
    heading.id = "lounge-heading";
    top.append(heading);
    const close = button("×", () => hidePanel(), top, "close");
    close.setAttribute("aria-label", "Close");
    dialog.append(top);
    if (name === "search") buildSearch(dialog);
    else if (name === "settings") buildSettings(dialog);
    else {
      const options = node("div", "", "options");
      const item = (title, hint, act) => {
        const el = button(title, act, options);
        if (hint) el.append(node("kbd", hint));
        return el;
      };
      item("Return to Netflix", "B", () => hidePanel());
      item("Search Netflix", "Y", () => openPanel("search"));
      item("Netflix home", "", browse);
      item("Toggle full screen", "F11", () => send("fullscreen"));
      item("Settings", "", () => openPanel("settings"));
      item("Open in Microsoft Edge", "", () => send("browser"));
      item("Quit Lounge", "", () => send("close"));
      dialog.append(options);
    }
    if (!dialog.open) {
      dialog.inert = false;
      dialog.showModal();
    }
    const initial = dialog.querySelector(
      name === "search" ? "input" : ".options button",
    );
    initial?.focus();
  }
  function buildSettings(surface) {
    const options = node("div", "", "options");
    const toggle = button("Hardware acceleration", () => {
      if (toggle.getAttribute("aria-busy") === "true") return;
      toggle.setAttribute("aria-busy", "true");
      send(toggle.getAttribute("aria-checked") === "true" ? "graphics:off" : "graphics:on");
    }, options);
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-label", "Hardware acceleration");
    toggle.setAttribute("aria-busy", "true");
    toggle.id = "hardware-acceleration";
    toggle.append(node("span", "…"));
    const status = node("div");
    status.id = "graphics-status";
    status.setAttribute("role", "status");
    toggle.setAttribute("aria-describedby", status.id);
    options.append(status);
    button("Back to Lounge menu", () => openPanel("menu"), options);
    surface.append(options);
    send("graphics:get");
  }
  addEventListener("lounge-graphics", ({ detail }) => {
    const toggle = dialog?.querySelector("#hardware-acceleration");
    if (!toggle || typeof detail?.enabled !== "boolean") return;
    toggle.setAttribute("aria-checked", String(detail.enabled));
    toggle.removeAttribute("aria-busy");
    toggle.lastElementChild.textContent = detail.enabled ? "On" : "Off";
    dialog.querySelector("#graphics-status").textContent = !detail.saved
      ? "Couldn’t save the setting. Try again."
      : detail.pending ? "Quit and reopen Lounge to apply this change." : "";
  });
  function buildSearch(surface) {
    const form = node("form");
    const input = node("input");
    input.type = "search";
    input.placeholder = "Titles, people, genres";
    input.setAttribute("aria-label", "Search Netflix");
    if (location.pathname === "/search")
      input.value = new URLSearchParams(location.search).get("q") || "";
    const submit = node("button", "Search", "submit");
    submit.type = "submit";
    form.append(input, submit);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (input.value.trim())
        location.assign(
          "https://www.netflix.com/search?" +
            new URLSearchParams({ q: input.value.trim() }),
        );
    });
    surface.append(form);
    const grid = node("div", "", "letters");
    function insert(value, erase = false) {
      const end = input.selectionEnd ?? input.value.length;
      let start = input.selectionStart ?? end;
      if (erase && start === end) start = Math.max(0, start - 1);
      input.setRangeText(value, start, end, "end");
    }
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
      button(ch, () => insert(ch), grid);
    button("Space", () => insert(" "), grid, "wide");
    button("Delete", () => insert("", true), grid, "wide");
    surface.append(grid);
  }
  const chromeCss = `
    :host { font:500 clamp(15px,1.2vw,25px)/1.35 "Segoe UI",Arial,sans-serif; color:white; color-scheme:dark; }
    *,*::before,*::after { box-sizing:border-box; }
    button,input { font:inherit; }
    button { border:0; cursor:pointer; color:#eee; background:#303030; border-radius:.5em; }
    :is(button,input):focus-visible,[data-lounge-focus] { outline:3px solid white;outline-offset:2px; }
    button:is(:hover,:focus-visible,[data-lounge-focus]) { color:#111; background:#fafafa; }
    .launcher { position:fixed; z-index:2147483600; right:1.3vw; bottom:1.6vh; background:#171717e8;
      border:1px solid #ffffff50; border-radius:99px; padding:.35em .85em; font-weight:600; }
    :host([data-player]) .launcher:not(:hover):not(:focus-visible) { opacity:0; }
    dialog { margin:auto; color:white; background:#151515; border:1px solid #ffffff22; border-radius:1.1em;
      box-shadow:0 1em 5em #0009; padding:1.6em; width:min(90vw,31em); max-height:90vh; overflow:auto; }
    dialog::backdrop { background:#000b; }
    header,form { display:flex; align-items:center; gap:.6em; } header { justify-content:space-between; margin-bottom:1.1em; }
    h1 { font:650 1.65em/1.1 "Segoe UI",Arial,sans-serif; letter-spacing:-.035em; margin:0; }
    .close { width:1.65em; height:1.65em; border-radius:50%; font-size:1.25em; }
    .options { display:grid; gap:.35em; }
    .options button { display:flex;align-items:center;justify-content:space-between;padding:.72em 1em;text-align:left; }
    kbd { font:inherit; font-size:.8em;opacity:.72; } input { width:100%;min-width:0;padding:.65em;background:#222;color:white;border:1px solid #666;border-radius:.4em; }
    .submit {padding:.7em 1.1em;} .letters { display:grid;grid-template-columns:repeat(6,1fr);gap:.35em;margin-top:.9em; }
    .letters button {padding:.44em;} .wide {grid-column:span 3;}
    .dock { position:fixed;top:16vh;left:3vw;width:clamp(200px,19vw,350px);z-index:3;
      padding:0 .4em .8em;max-height:79vh;overflow:auto;background:#141414; }
    .dock form {flex-wrap:wrap}.dock .submit {font-size:.88em;margin-bottom:.4em}
    .dock .letters {margin-top:.6em;gap:.22em}.dock .letters button {padding:.38em .1em;border-radius:.24em;}
    @media(prefers-reduced-motion:no-preference) {
      dialog {opacity:0;translate:0 .45em;transition:opacity 160ms ease-out,
        translate 160ms cubic-bezier(.2,.75,.2,1),display 160ms allow-discrete,overlay 160ms allow-discrete}
      dialog[open] {opacity:1;translate:0}
      dialog:not([open]), dialog:not([open])::backdrop {pointer-events:none}
      dialog::backdrop {opacity:0;transition:opacity 160ms ease-out,display 160ms allow-discrete,overlay 160ms allow-discrete}
      dialog[open]::backdrop {opacity:1}
      dialog[open] > :is(.options,form) {animation:menu-content 140ms ease-out}
      @keyframes menu-content {from{translate:0 .2em}to{translate:0}}
      button {transition:background-color 120ms,color 120ms,opacity 150ms}
      @starting-style {dialog[open]{opacity:0;translate:0 .45em}dialog[open]::backdrop{opacity:0}}
    }
  `;
  function install() {
    const host = node("div");
    host.setAttribute("data-netflix-lounge", "");
    shadow = host.attachShadow({ mode: "open" });
    const css = new CSSStyleSheet();
    css.replaceSync(chromeCss);
    shadow.adoptedStyleSheets = [css];
    menuButton = button("Lounge", () => openPanel("menu"), shadow, "launcher");
    menuButton.setAttribute("part", "launcher");
    menuButton.title = "Lounge menu (F10)";
    dialog = node("dialog");
    dialog.setAttribute("aria-labelledby", "lounge-heading");
    shadow.append(dialog);
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      hidePanel();
    });
    document.body.append(host);
    if (location.hostname === "www.netflix.com")
      watchControls = createWatchControls({ node, button, focus });
    if (location.hostname === "www.netflix.com")
      tv = createTelevision({
        node,
        button,
        focus,
        menu: () => openPanel("menu"),
      });
    let last = "";
    let pending = 0;
    let searchResults;
    const wide = matchMedia("(min-width: 850px)");
    const changes = new MutationObserver(scheduleDock);
    function scheduleDock() {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        watchControls?.attach();
        const results =
          !tv?.available() &&
          wide.matches &&
          location.pathname === "/search" &&
          document.querySelector(
            "#appMount .search .gallery, #appMount .search-results, #appMount .search .search-gallery, #appMount .search > .searchContent",
          );
        if (results === searchResults && dock?.isConnected) return;
        if (searchResults) searchResults.removeAttribute("data-lounge-results");
        searchResults = results;
        if (!results) {
          dock?.remove();
          dock = null;
          return;
        }
        results.setAttribute("data-lounge-results", "");
        if (!dock) {
          dock = node("aside", "", "dock");
          dock.setAttribute("aria-label", "Netflix search keyboard");
          buildSearch(dock);
          shadow.append(dock);
        }
      });
    }
    function updateRoute() {
      if (last === location.href) return;
      last = location.href;
      host.toggleAttribute("data-player", watching());
      hidePanel(false);
      clearMark();
      changes.disconnect();
      if (location.pathname === "/search" || watching()) {
        changes.observe(document.body, { childList: true, subtree: true });
        if (dock)
          dock.querySelector("input").value =
            new URLSearchParams(location.search).get("q") || "";
      }
      scheduleDock();
    }
    updateRoute();
    window.navigation?.addEventListener("currententrychange", updateRoute);
    window.addEventListener("popstate", updateRoute);
    wide.addEventListener("change", scheduleDock);
    if (recovery)
      document
        .querySelectorAll("[data-command]")
        .forEach((el) =>
          el.addEventListener("click", () => send(el.dataset.command)),
        );
  }
  function clearMark() {
    marked?.removeAttribute("data-lounge-focus");
    marked = null;
  }
  function focus(el) {
    if (!el) return;
    clearMark();
    marked = el;
    el.setAttribute("data-lounge-focus", "");
    el.focus({ preventScroll: true });
    if (el.closest("[data-tv-shelf]")) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 65 || rect.bottom > innerHeight - 12)
      el.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: motion.matches ? "instant" : "smooth",
      });
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 1 &&
      r.height > 1 &&
      !el.closest("[inert],[hidden],[aria-hidden=true]") &&
      getComputedStyle(el).visibility === "visible"
    );
  };
  function scope() {
    if (dialog?.open) return dialog;
    if (watchControls?.scope()) return watchControls.scope();
    if (tv?.scope()) return tv.scope();
    return (
      [
        ...document.querySelectorAll(
          "dialog[open],[role=dialog],.previewModal--container",
        ),
      ]
        .filter(visible)
        .at(-1) || document
    );
  }
  function controls(base) {
    const elems = [...base.querySelectorAll(interact)].filter(
      (el) =>
        !el.disabled && !el.matches("[aria-disabled=true]") && visible(el),
    );
    if (base === document && menuButton && !watching()) elems.push(menuButton);
    if (base === document && dock)
      elems.push(...[...dock.querySelectorAll(interact)].filter(visible));
    return elems;
  }
  const active = () => shadow?.activeElement || document.activeElement;
  const arrows = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  let turningShelf = false;
  function shelfStep(current, dx) {
    const tile = current?.closest(".slider-item"),
      row = tile?.closest(".slider");
    if (!row) return false;
    if (turningShelf) return true;
    const links = () =>
      [...row.querySelectorAll(".slider-item")]
        .map((el) => el.querySelector("a[href],button,[role=link],[tabindex]"))
        .filter((el) => el && visible(el));
    const onScreen = (el) => {
      const b = el.getBoundingClientRect();
      return b.left + b.width / 2 > 0 && b.left + b.width / 2 < innerWidth;
    };
    const currentLinks = links();
    const next =
      currentLinks[currentLinks.findIndex((el) => tile.contains(el)) + dx];
    if (next && onScreen(next)) {
      focus(next);
      return true;
    }
    const handle = row.querySelector(dx > 0 ? ".handleNext" : ".handlePrev");
    if (!handle || !visible(handle)) return false;
    const before = new Set(
      currentLinks.filter(onScreen).map((el) => el.href || el.textContent),
    );
    turningShelf = true;
    handle.click();
    const until = performance.now() + 900;
    function findNext() {
      if (!row.isConnected || dialog?.open) {
        turningShelf = false;
        return;
      }
      const page = links().filter(onScreen);
      const fresh = page.filter((el) => !before.has(el.href || el.textContent));
      const target = dx > 0 ? fresh[0] : fresh.at(-1);
      if (target || performance.now() > until) {
        turningShelf = false;
        focus(target || page[dx > 0 ? 0 : page.length - 1]);
      } else requestAnimationFrame(findNext);
    }
    requestAnimationFrame(findNext);
    return true;
  }
  function move(key) {
    document.documentElement.dataset.loungePad = "";
    const base = scope(),
      items = controls(base),
      current = active();
    if (tv?.navigate(current, key, base)) return;
    if (!items.includes(current)) {
      const first =
        items.find((e) =>
          e.matches(
            '[data-uia="header-login-link"],.profile-link,.billboard-links a,input:not([type=hidden])',
          ),
        ) ||
        items.find(
          (el) =>
            el.getBoundingClientRect().bottom > 0 &&
            el.getBoundingClientRect().top < innerHeight,
        );
      return focus(first);
    }
    const [dx, dy] = arrows[key],
      a = current.getBoundingClientRect();
    if (dx && base === document && shelfStep(current, dx)) return;
    let best = null,
      score = Infinity;
    for (const el of items) {
      if (el === current || el.contains(current) || current.contains(el))
        continue;
      const b = el.getBoundingClientRect(),
        cx = b.x + b.width / 2,
        cy = b.y + b.height / 2;
      if (cx < 0 || cx > innerWidth || (dx && (cy < 0 || cy > innerHeight)))
        continue;
      const x = cx - (a.x + a.width / 2),
        y = cy - (a.y + a.height / 2);
      const forward = x * dx + y * dy,
        cross = Math.abs(dx ? y : x);
      if (forward < 3) continue;
      const overlap = dx
        ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        : Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const rank = forward + cross * (overlap > 0 ? 1 : 5);
      if (rank < score) {
        best = el;
        score = rank;
      }
    }
    if (best) focus(best);
  }
  function back() {
    if (dialog?.open) return hidePanel();
    if (watchControls?.back() || tv?.back()) return;
    if (editing(active())) return active().blur();
    const close = document.querySelector(
      '[data-uia="previewModal-closebtn"],[data-uia="control-back-to-browsing"],.previewModal-close',
    );
    if (close && visible(close)) return close.click();
    if (
      window.navigation?.canGoBack ||
      (!window.navigation && history.length > 1)
    )
      history.back();
    else if (!["/browse", "/", "/login"].includes(location.pathname)) browse();
    else openPanel("menu");
  }
  function select() {
    const el = active(),
      base = scope();
    if (
      el?.matches(interact) &&
      visible(el) &&
      (base === document || base.contains(el))
    ) {
      if (editing(el)) el.focus();
      else el.click();
    } else if (watching()) {
      const video = document.querySelector("video");
      if (video) {
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      }
    } else move("ArrowDown");
  }
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const el = active();
      if (e.key === "F10" || e.key === "F11") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) {
          if (e.key === "F11") send("fullscreen");
          else if (dialog?.open) hidePanel();
          else openPanel("menu");
        }
        return;
      }
      if (
        watching() &&
        !dialog?.open &&
        (arrows[e.key] || ["Enter", " ", "Escape"].includes(e.key)) &&
        watchControls?.scope()
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat && !arrows[e.key]) return;
        if (!watchControls.handle(e.key,e.repeat) && arrows[e.key]) move(e.key);
        return;
      }
      if (
        e.key === "Escape" &&
        (dialog?.open ||
          tv?.scope() ||
          (!watching() && !editing(el) && scope() === document))
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        back();
        return;
      }
      if (
        (editing(el) &&
          !(
            tv?.scope()?.contains(el) &&
            ["ArrowDown", "ArrowUp"].includes(e.key)
          )) ||
        (watching() && !dialog?.open)
      )
        return;
      if (
        e.key === "Enter" &&
        (dialog?.open || dock?.contains(el) || el?.closest("[data-tv-ui]"))
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) select();
        return;
      }
      if (arrows[e.key]) {
        e.preventDefault();
        e.stopImmediatePropagation();
        move(e.key);
      }
      if (e.key === "/" && !recovery) {
        e.preventDefault();
        openPanel("search");
      }
    },
    true,
  );
  document.addEventListener(
    "pointermove",
    () => {
      delete document.documentElement.dataset.loungePad;
      clearMark();
    },
    { passive: true },
  );
  document.addEventListener(
    "focusout",
    (e) => {
      if (e.target === marked) clearMark();
    },
    true,
  );
  document.addEventListener("keyup", e => watchControls?.release(e.key), true);
  const held = new Map();
  function poll(now) {
    if (document.hasFocus() && !document.hidden) {
      for (const pad of navigator.getGamepads?.() || []) {
        if (!pad || pad.mapping !== "standard") continue;
        for (const [i, key] of [
          [0, "A"],
          [1, "B"],
          [3, "Y"],
          [8, "Menu"],
          [9, "Full"],
          [12, "ArrowUp"],
          [13, "ArrowDown"],
          [14, "ArrowLeft"],
          [15, "ArrowRight"],
        ]) {
          const dir = arrows[key],
            down =
              pad.buttons[i]?.pressed ||
              (dir &&
                ((dir[0] && pad.axes[0] * dir[0] > 0.65) ||
                  (dir[1] && pad.axes[1] * dir[1] > 0.65)));
          const id = pad.index + ":" + i,
            until = held.get(id);
          if (!down) {
            if (held.has(id)) watchControls?.release(key);
            held.delete(id);
            continue;
          }
          if (until !== undefined && (!dir || now < until)) continue;
          activity();
          held.set(id, now + (until === undefined ? 390 : 145));
          document.documentElement.dataset.loungePad = "";
          if (
            watching() &&
            !dialog?.open &&
            (dir || key === "A" || key === "B") &&
            watchControls?.handle(key,until !== undefined)
          )
            continue;
          if (dir) {
            move(key);
          } else if (key === "A") select();
          else if (key === "B") back();
          else if (key === "Y" && !recovery) openPanel("search");
          else if (key === "Full") send("fullscreen");
          else if (key === "Menu") {
            if (dialog?.open) hidePanel();
            else openPanel("menu");
          }
        }
      }
    } else held.clear();
    requestAnimationFrame(poll);
  }
  window.addEventListener("gamepaddisconnected", () => held.clear());
  if (document.body) install();
  else document.addEventListener("DOMContentLoaded", install, { once: true });
  requestAnimationFrame(poll);
})();
