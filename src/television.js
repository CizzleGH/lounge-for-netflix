function createTelevision({ node, button, focus, menu }) {
  const one = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) =>
    Array.from(root.querySelectorAll(selector));
  const label = (e) =>
    (e?.getAttribute("aria-label") || e?.textContent || "").trim();
  const content = (e) => e?.textContent?.trim() || "";
  const ui = (el, attribute) => {
    el.dataset.tvUi = "";
    if (attribute) el.setAttribute(attribute, "");
    return el;
  };
  const image = (src, cls) => {
    const el = node("img", "", cls);
    el.alt = "";
    el.draggable = false;
    if (src) el.src = src;
    return el;
  };
  const art = (e) => e?.currentSrc || e?.getAttribute("src") || "";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const behavior = () => reducedMotion.matches ? "instant" : "smooth";
  const linkSelector =
    'a[href*="jbv="],a[href^="/title/"],a[href*="/watch/"],a[href^="/game/"],a[href^="/games/"]';
  const nativeLinks = (root) =>
    all(linkSelector, root).filter(
      (a) => !a.closest("[data-tv-ui]") && one("img", a),
    );
  const tileName = (a) =>
    a.getAttribute("aria-label") || one("img", a)?.alt || a.textContent.trim();
  const rows = new WeakMap(),
    detailsCache = new Map();
  let nav,
    nativeNav,
    search,
    panel,
    modal,
    selected,
    sourceTile,
    detailMode = "",
    seasonOptions = [],
    loadedSeason = "",
    lastPath = location.pathname;
  let requestedSeasons = false,
    fromOverview = false;
  let recommendations = [],
    searchCategories = [];
  let queue = 0,
    searchTimer = 0,
    searchFallback = 0,
    lastScroll = 0;
  const main = () => one("#main-view,[role=main],main");
  const detailNode = () => one(".previewModal--container.detail-modal");
  const watch = () => location.pathname.startsWith("/watch/");
  const available = () => !!one("[data-uia=nav-home]") && !watch();
  const nativeSearch = () =>
    one('[data-uia="navigation+actions+search+input"]');
  const currentQuery = () =>
    new URLSearchParams(location.search).get("q") || "";
  const meaningful = (target, text) => {
    if (target.textContent !== text) target.textContent = text;
  };
  function poster(a) {
    if (a.dataset.tvFallbackPoster) return a.dataset.tvFallbackPoster;
    const imgs = all("img", a),
      portrait = imgs.find(
        (i) => i.naturalHeight > i.naturalWidth && i.naturalWidth > 30,
      );
    return art(portrait || imgs[0]);
  }
  function openTitle(a) {
    autoAllowed = true;
    stopShelfClip();
    sourceTile = document.activeElement;
    if (a.isConnected) a.click();
    else location.assign(a.href);
  }
  function drawerBack() {
    if (
      detailMode === "credits" ||
      (detailMode === "episodes" && fromOverview)
    ) {
      setMode("overview");
      return true;
    }
    if (modal?.isConnected) {
      const close = one(
        ".previewModal-closebtn,[data-uia=previewModal-closebtn]",
        modal,
      );
      if (close) {
        close.click();
        return true;
      }
    }
    if (search) {
      closeSearch(true);
      return true;
    }
    return false;
  }
  let tabTimer = 0,
    tabCursor = null;
  function leaveTab() {
    clearTimeout(tabTimer);
    tabCursor?.removeAttribute("data-tv-tab-focus");
    tabCursor = null;
  }
  function leaveShelf() {
    if (!selected) return;
    stopShelfClip();
    const previous = activeRecord;
    selected.removeAttribute("data-tv-active");
    selected.closest("[data-tv-row]")?.removeAttribute("data-tv-selected-row");
    selected = null;
    activeRecord = null;
    if (previous) paintCard(previous);
  }
  function highlightTab(tab) {
    if (tab === tabCursor) return;
    leaveTab();
    leaveShelf();
    tabCursor = tab;
    tab.dataset.tvTabFocus = "";
    if (
      !tab.matches("a[href]") ||
      (tab.pathname === location.pathname && !search)
    )
      return;
    tabTimer = setTimeout(() => {
      if (
        tab.isConnected &&
        tab === tabCursor &&
        document.activeElement === tab &&
        !detailNode() &&
        !watch() &&
        !document.hidden
      )
        tab.click();
    }, 650);
  }
  function currentTab() {
    return (
      nav && (one(".tv-tabs a[data-current]", nav) || one(".tv-tabs a", nav))
    );
  }
  function focusTab(tab) {
    if (!tab) return;
    focus(tab);
    highlightTab(tab);
  }
  function featured() {
    return all("[data-uia=billboard]").find(
      (el) => el.getBoundingClientRect().height > 1,
    );
  }
  function previewFocus(hero) {
    leaveTab();
    leaveShelf();
    hero.dataset.tvPreviewFocus = "";
  }
  function focusPreview(hero) {
    hero.focus({ preventScroll: true });
    previewFocus(hero);
    window.scrollTo({ top: 0, behavior: behavior() });
  }
  function setupPreview() {
    const hero = featured();
    if (!hero || hero.hasAttribute("data-tv-preview")) return;
    hero.dataset.tvPreview = "";
    hero.tabIndex = 0;
    hero.addEventListener("focus", () => previewFocus(hero));
    hero.addEventListener("blur", () => delete hero.dataset.tvPreviewFocus);
    hero.addEventListener("pointermove", (e) => {
      if (
        (!e.movementX && !e.movementY) ||
        e.target.closest("button,a") ||
        hero.hasAttribute("data-tv-preview-focus")
      )
        return;
      hero.focus({ preventScroll: true });
      previewFocus(hero);
    });
    hero.addEventListener("pointerleave", () => {
      if (!document.documentElement.hasAttribute("data-lounge-pad"))
        delete hero.dataset.tvPreviewFocus;
    });
    hero.addEventListener("click", (e) => {
      if (e.target.closest("button,a")) return;
      const details = one("[data-uia=billboard-more-info]", hero);
      if (details) details.click();
    });
  }
  addEventListener("blur", leaveTab);
  function setupNavigation() {
    const header = one('[data-uia="navigation"]');
    if (!available() || !header) {
      leaveTab();
      nav?.remove();
      nav = null;
      nativeNav = null;
      return;
    }
    if (nav?.isConnected && nativeNav === header) {
      for (const a of all("a[href]", nav))
        a.toggleAttribute(
          "data-current",
          a.pathname === location.pathname && !search,
        );
      return;
    }
    leaveTab();
    nav?.remove();
    nativeNav = header;
    nav = ui(node("nav"), "data-tv-nav");
    nav.setAttribute("aria-label", "Netflix");
    const change = button(
      "",
      () => location.assign("/profiles"),
      nav,
      "tv-avatar",
    );
    change.setAttribute("aria-label", "Switch profile");
    const avatar = art(
      one('[data-uia="navigation+profile-menu+Avatar"]', header),
    );
    if (avatar) change.append(image(avatar));
    const center = node("div", "", "tv-tabs");
    nav.append(center);
    center.addEventListener("focusin", (e) => {
      if (e.target.matches("button,a")) highlightTab(e.target);
    });
    center.addEventListener("focusout", leaveTab);
    center.addEventListener("pointermove", (e) => {
      const tab = e.target.closest("button,a");
      if (tab && (e.movementX || e.movementY)) {
        tab.focus({ preventScroll: true });
        highlightTab(tab);
      }
    });
    center.addEventListener("pointerleave", () => {
      if (!document.documentElement.hasAttribute("data-lounge-pad")) leaveTab();
    });
    const find = button("", openSearch, center, "tv-find");
    find.setAttribute("aria-label", "Search");
    find.dataset.tvSearch = "";
    const nativeIcon = one(
      '[data-uia="navigation+actions+search+icon"] svg',
      header,
    );
    if (nativeIcon) find.append(nativeIcon.cloneNode(true));
    else {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const path = document.createElementNS(svg.namespaceURI, "path");
      svg.setAttribute("viewBox", "0 0 24 24");
      path.setAttribute(
        "d",
        "M16.4 16.4 22 22 M18.5 10.5a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
      );
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "2");
      svg.append(path);
      find.append(svg);
    }
    for (const id of ["home", "series", "movies", "myProfile"]) {
      const src = one('[data-uia="nav-' + id + '"]', header);
      if (!src) continue;
      const a = node(
        "a",
        content(one("[data-uia=navigation-item-text]", src)) ||
          src.getAttribute("aria-label") ||
          src.innerText.trim(),
      );
      a.href = src.href;
      a.toggleAttribute("data-current", a.pathname === location.pathname);
      a.addEventListener("click", (e) => {
        e.preventDefault();
        if (search) closeSearch(false);
        clearTimeout(tabTimer);
        const live = one('[data-uia="nav-' + id + '"]', nativeNav);
        if (live?.isConnected) live.click();
        else location.assign(a.href);
      });
      center.append(a);
    }
    const brand = button("", menu, nav, "tv-brand");
    brand.setAttribute("aria-label", "Lounge menu");
    brand.append(node("i"));
    document.body.append(nav);
  }
  function topPromos(html) {
    const records = Object.values(publicGraphData(html));
    const imageUrl = (art) => netflixMedia(Object.entries(art || {})
      .find(([k]) => k.startsWith("urlsSized("))?.[1]?.[0]?.url);
    const entries = records.filter(r => r?.__typename === "PulseTop10ItemEntity" &&
      r.top10?.category === "ENGLISH_SERIES" && r.top10.weeklyRank <= 5)
      .sort((a,b) => a.top10.weeklyRank - b.top10.weeklyRank)
      .map(r => ({
        title: r.top10Video?.parentShow?.title || r.top10Video?.title,
        art: imageUrl(r.artwork?.storyArt), logo: imageUrl(r.artwork?.logoArt),
        detail: "#" + r.top10.weeklyRank + " in Netflix’s Global Top 10 English Shows",
      })).filter(p => p.title && p.art);
    return Array.from(new Map(entries.map(p => [p.detail,p])).values());
  }

  let activeGate;
  function updateProfileGate() {
    const gate = one("[data-uia=profile-gate-screen]");
    if (activeGate && activeGate.el !== gate) {
      activeGate.stop();
      activeGate = null;
    }
    if (!gate) return;
    const options = all('[data-uia^="profile-selector+tile"]', gate);
    if (!options.length || activeGate) return;
    const pick = all('[data-uia="profile-selector"] button', gate);
    gate.style.setProperty("--gate-avatar", Math.min(11.7, 60 / pick.length) + "vh");
    const selected = options[Number(sessionStorage.getItem("lounge.profileIndex"))] || options[0];
    function mark(button) {
      if (!button) return;
      for (const b of pick) b.toggleAttribute("data-tv-avatar",b===button);
    }
    const highlight = e => mark(e.target.closest('[data-uia="profile-selector"] button'));
    gate.addEventListener("focusin",highlight);
    for (const b of pick) b.addEventListener("pointerenter", () => b.focus({preventScroll:true}));
    if (!gate.contains(document.activeElement)) selected.focus({preventScroll:true});
    mark(pick.includes(document.activeElement) ? document.activeElement : selected);
    const heading = one("h1",gate);
    if (heading) heading.before(ui(image("https://netflix-lounge.localhost/wordmark.png","tv-gate-wordmark")));
    if (/^who.s watching\?$/i.test(content(heading))) heading.textContent="Choose a Profile";
    options.forEach((b,i) => b.addEventListener("click", () => sessionStorage.setItem("lounge.profileIndex", String(i))));
    const layer = ui(node("div","","tv-gate-promo"));
    layer.setAttribute("aria-hidden","true");
    gate.prepend(layer);
    const request = new AbortController();
    let timer, index = 0, generation = 0;
    activeGate = {el:gate, stop() { ++generation; clearInterval(timer); request.abort(); layer.remove(); }};
    const local = "https://netflix-lounge.localhost/gate-event";
    const eventTime = Date.parse("2026-12-11T23:00:00Z");
    const upcoming = Date.now() < eventTime;
    const event = {title:"Fury vs. Joshua", art:local+".webp", logo:local+"-logo.webp",
      detail:upcoming ? "Rousing  •  Exciting  •  Sports Event" : "Sports Event"};
    const key = "lounge.publicTopShows.v2";
    let chart = [], savedAt = 0;
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(saved?.items) && Date.now()-saved.time < 8*86400000) {
        chart = saved.items.filter(p => typeof p.title==="string" && netflixMedia(p.art));
        savedAt = saved.time;
      }
    } catch {}
    function show() {
      if (!gate.isConnected || document.hidden || request.signal.aborted) return;
      const choices = upcoming ? [event,...chart] : chart.length ? chart : [event];
      const promo = choices[index++ % choices.length];
      const token = ++generation;
      if (layer.dataset.art === promo.art) return;
      const backdrop = image(promo.art, "tv-gate-art");
      const text = node("div","","tv-gate-caption");
      const name = node("strong",promo.title);
      text.append(name);
      if (promo.logo) {
        const logo = image(promo.logo);
        logo.onload = () => name.replaceWith(logo);
      }
      text.append(node("span",promo.detail));
      if (promo === event && upcoming) {
        const date = new Date(eventTime);
        text.append(node("b","Live Event • "+date.toLocaleString(undefined,{
          month:"long",day:"numeric",hour:"numeric",timeZoneName:"short"})));
      }
      backdrop.decode().then(() => {
        if (token !== generation || !gate.isConnected) return;
        const previous = layer.lastElementChild;
        const slide = node("div", "", "tv-gate-slide");
        slide.append(backdrop, text);
        if (previous) slide.classList.add("tv-gate-arriving");
        layer.append(slide);
        layer.dataset.art = promo.art;
        if (!previous) return;
        const finish = () => {
          previous.remove();
          slide.classList.remove("tv-gate-arriving");
        };
        const fade = slide.getAnimations()[0];
        if (fade) fade.finished.then(finish, finish);
        else finish();
      }).catch(() => {});
    }
    show();
    timer = setInterval(show,10000);
    if (Date.now()-savedAt > 6*3600000) {
      fetch("/tudum/top10/tv",{credentials:"omit",signal:request.signal})
        .then(r => r.ok ? r.text() : "").then(html => {
          if (!html || request.signal.aborted) return;
          const items=topPromos(html);
          if (!items.length) return;
          chart=items;
          if (!upcoming) {index=0;show();}
          try {localStorage.setItem(key,JSON.stringify({time:Date.now(),items}));} catch {}
        }).catch(()=>{});
    }
  }
  function advanceShelf(row, force = false) {
    if (!row || !row.track.isConnected) return;
    if (force) row.advanceFrom = document.activeElement;
    if (row.pendingPage) return;
    const next = one(
      'button[data-uia="carousel-hawkins-right-button"],button[aria-label="See more titles" i]',
      row.scroller,
    );
    if (!next || next.disabled || next.getAttribute("aria-disabled") === "true")
      return;
    const end = row.track.lastElementChild;
    if (!end || (!force && row.pageEnd === end)) return;
    row.pageEnd = end;
    row.paged = true;
    row.pendingPage = true;
    let attempts = 0;
    const advance = () => {
      if (
        !row.track.isConnected ||
        end !== row.track.lastElementChild ||
        !next.isConnected ||
        next.disabled ||
        ++attempts > 4
      ) {
        row.pendingPage = false;
        const from = row.advanceFrom;
        row.advanceFrom = null;
        if (
          from &&
          from === document.activeElement &&
          from === end &&
          from.nextElementSibling
        )
          focus(from.nextElementSibling);
        return;
      }
      next.click();
      setTimeout(() => {
        if (row.track.isConnected) {
          updateRow(row.track.parentElement);
          if (search?.dataset.category) refreshSearch();
        }
        advance();
      }, 450);
    };
    advance();
  }
  function updateRow(section, force = true) {
    const scroller = one("[data-uia=carousel-scroller]", section);
    if (!scroller) return;
    let row = rows.get(section);
    const identity = location.pathname + "|" + content(one("h2", section));
    const changed = row && (row.identity !== identity || row.scroller !== scroller ||
      !row.track.isConnected || !row.info.isConnected);
    // Artwork loads and player mutations can schedule many syncs per frame.
    // Only rebuild the title map for a shelf whose source actually changed.
    if (row && !force && !changed && !row.dirty) return;
    const items = nativeLinks(scroller);
    if (!items.length) return;
    if (changed) {
      for (const record of row.cards.values()) forgetCard(record);
      row.track.remove();
      row.info.remove();
      row = null;
    }
    if (!row) {
      const track = ui(node("div", "", "tv-track"), "data-tv-shelf");
      const info = ui(node("div", "", "tv-row-info"));
      section.append(track, info);
      section.dataset.tvRow = "";
      scroller.inert = true;
      row = { track, info, cards: new Map(), scroller, identity };
      track.addEventListener(
        "scroll",
        () => {
          const end = track.lastElementChild;
          if (
            track.scrollLeft > 0 &&
            end &&
            end.getBoundingClientRect().left < innerWidth * 1.4
          )
            advanceShelf(row);
        },
        { passive: true },
      );
      rows.set(section, row);
    }
    row.dirty = false;
    const seen = new Set();
    for (const a of items) {
      const id = titleId(a) || a.href;
      if (seen.has(id)) continue;
      seen.add(id);
      let record = row.cards.get(id);
      if (!record) {
        const b = button(
          "",
          () =>
            openTitle(
              titleId(record.anchor) === record.id
                ? record.anchor
                : record.fallback,
            ),
          row.track,
          "tv-card",
        );
        const caption = node("span", "", "tv-card-caption");
        b.append(caption);
        record = makeCardImages(b, a, caption, row);
        record.fallback = a.cloneNode(false);
        record.fallback.setAttribute("aria-label", tileName(a));
        // A paged-out title needs its URL, not a detached image that can
        // keep the decoded artwork and its original carousel alive.
        record.fallback.dataset.tvFallbackPoster = poster(a);
        row.cards.set(id, record);
        const activate = () => activateCard(row, record);
        b.addEventListener("focus", activate);
        b.addEventListener("pointerdown", activate);
        b.addEventListener("pointermove", (event) => {
          if (event.movementX || event.movementY) activate();
        });
      }
      record.anchor = a;
      const title = tileName(a);
      meaningful(record.caption, title);
      if (record.b.getAttribute("aria-label") !== title)
        record.b.setAttribute("aria-label", title);
      if (nearCards.has(record)) paintCard(record);
    }
    for (const [id, r] of row.cards) {
      if (!seen.has(id) && !row.paged) {
        forgetCard(r);
        r.b.remove();
        row.cards.delete(id);
      } else if (!seen.has(id) && (!r.anchor.isConnected || titleId(r.anchor) !== r.id)) {
        r.anchor = r.fallback;
      }
    }
  }
  function titleId(anchor) {
    const url = new URL(anchor.href),
      id =
        url.searchParams.get("jbv") ||
        url.pathname.split("/").filter(Boolean).at(-1);
    return /^\d+$/.test(id) ? id : "";
  }
  const cardRecords = new WeakMap(),
    nearCards = new Set(),
    pendingTitles = new Set(),
    portraits = new Map();
  // A newly opened shelf can reuse today's verified genre posters immediately.
  const portraitKey =
    "lounge.boxshots." +
    (document.documentElement.lang || navigator.language) +
    "." +
    Math.floor(Date.now() / 86400000);
  try {
    for (const [id, url] of JSON.parse(
      localStorage.getItem(portraitKey) || "[]",
    ).slice(-1200))
      if (/^\d+$/.test(id) && netflixMedia(url)) portraits.set(id, url);
    for (const key of Object.keys(localStorage))
      if (
        key.startsWith(
          portraitKey.slice(0, portraitKey.lastIndexOf(".") + 1),
        ) &&
        key !== portraitKey
      )
        localStorage.removeItem(key);
  } catch {}
  function rememberPosters(entries) {
    let changed = false;
    for (const [id, url] of entries) {
      if (portraits.get(id) === url) continue;
      boundSet(portraits, id, url, 1200);
      changed = true;
    }
    if (changed)
      try {
        localStorage.setItem(portraitKey, JSON.stringify([...portraits]));
      } catch {}
  }
  let shelfVideo,
    clipTimer,
    activeRecord,
    running = 0;
  function boundSet(cache, id, value, limit) {
    cache.delete(id);
    cache.set(id, value);
    if (cache.size > limit) cache.delete(cache.keys().next().value);
  }
  function makeCardImages(b, a, caption, row) {
    const pic = image("", "tv-card-image"),
      mark = image("", "tv-wordmark");
    b.prepend(pic);
    b.append(mark);
    const record = {
      b,
      img: pic,
      mark,
      caption,
      anchor: a,
      id: titleId(a),
      row,
    };
    record.broken = new Set();
    record.views = {};
    record.unsuitableWide = new Set();
    screenObserver.observe(b);
    cardRecords.set(b, record);
    artObserver.observe(b);
    return record;
  }
  function localCover(id, role, nativeSrc) {
    const file = id + "-" + role + ".webp";
    if (
      !localCardFiles.has(file) ||
      !/^en(?:-|$)/i.test(document.documentElement.lang || "en")
    )
      return "";
    const editions = localCardFiles.get(file);
    if (editions) {
      const name =
        nativeSrc &&
        new URL(nativeSrc, location.href).pathname.split("/").at(-1);
      if (!editions.includes(name)) {
        const plain = id + "-" + role + "-plain.webp";
        return localCardFiles.has(plain)
          ? "https://netflix-lounge.localhost/artwork/" + plain
          : "";
      }
    }
    return "https://netflix-lounge.localhost/artwork/" + file;
  }
  // Cache by image edition: the same title can have several different compositions.
  const framingKey = "lounge.subjectFrames.v1";
  let frames = new Map();
  try {
    const entries = JSON.parse(localStorage.getItem(framingKey) || "[]");
    frames = new Map(
      entries
        .slice(-256)
        .filter(([key, p]) => typeof key === "string" && validPoint(p)),
    );
  } catch {}
  function validPoint(point) {
    return (
      Array.isArray(point) &&
      point.length === 2 &&
      point.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    );
  }
  const failedFrames = new Map();
  let pendingFrame = null;
  function frameKey(scene) {
    return scene.key || scene.src.split("/").at(-1);
  }
  function nextFrame() {
    if (
      pendingFrame ||
      document.hidden ||
      watch() ||
      detailNode() ||
      !window.ipc
    )
      return;
    for (const r of visibleCards) {
      const scene = r.frameSource;
      if (!scene || !r.b.isConnected || (search && r.row)) continue;
      // Give dedicated portraits priority over running inference on a temporary still.
      if (!r.timedOut && detailsCache.get(r.id)?.collections?.some(
        id => !(collections.get(id) > Date.now()))) continue;
      const key = frameKey(scene);
      if (frames.has(key) || failedFrames.get(key) > Date.now()) continue;
      const token = crypto.randomUUID().replaceAll("-", "");
      pendingFrame = {
        key,
        token,
        timer: setTimeout(() => finishFrame(token, null), 20000),
      };
      window.ipc.postMessage(
        "frame-art " +
          token +
          " " +
          (scene.point?.[0] ?? 0.5) +
          " " +
          scene.src,
      );
      break;
    }
  }
  function finishFrame(token, point) {
    if (!pendingFrame || token !== pendingFrame.token) return;
    const { key, timer } = pendingFrame;
    clearTimeout(timer);
    if (validPoint(point)) {
      boundSet(frames, key, point, 256);
      try {
        localStorage.setItem(framingKey, JSON.stringify([...frames]));
      } catch {}
    } else boundSet(failedFrames, key, Date.now() + 600000, 256);
    for (const record of nearCards) {
      if (record.frameSource && frameKey(record.frameSource) === key)
        paintCard(record);
    }
    pendingFrame = null;
    nextFrame();
  }
  addEventListener("lounge-art-framed", (e) => {
    if (Array.isArray(e.detail)) finishFrame(...e.detail);
  });
  function frameScene(r, scene) {
    // CSS percentage positions divide the overflow, not the source image.
    const width = r.img.naturalWidth || scene.width;
    const height = r.img.naturalHeight || scene.height;
    if (!width || !height) return "center";
    const scale = Math.max(r.b.clientWidth / width, r.b.clientHeight / height);
    const position = (source, frame, focal) => {
      const overflow = source * scale - frame;
      return overflow > 0.5
        ? 100 *
            Math.max(
              0,
              Math.min(1, (source * scale * focal - frame / 2) / overflow),
            )
        : 50;
    };
    return (
      position(width, r.b.clientWidth, scene.point?.[0] ?? 0.5) +
      "% " +
      position(height, r.b.clientHeight, scene.point?.[1] ?? 0.5) +
      "%"
    );
  }
  const frameObserver = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const r = cardRecords.get(target);
      if (r?.scene) r.img.style.objectPosition = frameScene(r, r.scene);
    }
  });
  const visibleCards = new Set();
  const readyArt = new Map();
  const cacheName =
    "lounge.tileEditions.v1." +
    (document.documentElement.lang || navigator.language);
  function allowedArt(url) {
    if (typeof url !== "string" || !url) return false;
    const local = "https://netflix-lounge.localhost/artwork/";
    return url.startsWith(local)
      ? localCardFiles.has(url.slice(local.length))
      : Boolean(netflixMedia(url));
  }
  try {
    for (const [key, entry] of JSON.parse(
      localStorage.getItem(cacheName) || "[]",
    ).slice(-320)) {
      if (
        entry.until > Date.now() &&
        allowedArt(entry.plan.src) &&
        (!entry.plan.logo || allowedArt(entry.plan.logo)) &&
        (!entry.plan.point || validPoint(entry.plan.point))
      )
        readyArt.set(key, entry);
    }
  } catch {}
  let saveTimer = 0,
    revealFrame = 0;
  function saveArt() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      localStorage.setItem(cacheName, JSON.stringify([...readyArt]));
    } catch {}
  }
  addEventListener("pagehide", saveArt);
  function queueReveal() {
    if (!revealFrame) revealFrame = requestAnimationFrame(revealArt);
  }
  function revealArt() {
    revealFrame = 0;
    // Commit nearby artwork before scrolling brings it into the viewport.
    for (const r of new Set([...visibleCards, ...nearCards])) {
      if (!r.b.isConnected) continue;
      if (r.stage?.ready) {
        if (
          r.shown !== r.stage &&
          !(r.holdCover && r.mode === "tile" && visibleCards.has(r))
        )
          showArt(r, r.stage);
      } else if (
        r.cover?.ready &&
        !r.shown &&
        visibleCards.has(r) &&
        r.coverDue
      ) {
        r.holdCover =
          r.mode === "tile" &&
          r.cover.img.naturalWidth <= r.cover.img.naturalHeight;
        showArt(r, r.cover);
      }
    }
  }
  function showArt(r, stage) {
    if (r.img !== stage.img) {
      r.img.replaceWith(stage.img);
      r.img = stage.img;
    }
    if (r.mark !== stage.mark) {
      r.mark.replaceWith(stage.mark);
      r.mark = stage.mark;
    }
    const { plan } = stage;
    r.scene = plan.point ? { point: plan.point } : null;
    // Keep the whole composed cover, including when a search neighbor expands.
    if (!stage.expanded) {
      const aspect = r.img.naturalWidth / r.img.naturalHeight;
      const basis = !plan.point && aspect > 0 && aspect <= 1
        ? String(aspect)
        : "";
      if (r.b.style.getPropertyValue("--tv-portrait-aspect") !== basis) {
        r.b.style.setProperty("--tv-portrait-aspect", basis);
        if (r.row && selected?.parentElement === r.row.track &&
            (r.b.compareDocumentPosition(selected) & Node.DOCUMENT_POSITION_FOLLOWING)) {
          if (!shelfFrame) alignShelf(r.row.track, selected);
        }
      }
    }
    r.img.style.objectPosition = r.scene ? frameScene(r, r.scene) : "center";
    r.shown = stage;
    if (!stage.expanded && stage === r.stage) r.cover = null;
    const changedShape = r.b.hasAttribute("data-tv-wide") !== stage.expanded;
    r.b.toggleAttribute("data-tv-wide", stage.expanded);
    if (!r.row && changedShape) sizeSearchRow(r.b.parentElement);
    r.b.dataset.tvArtReady = "";
    updateWordmark(r);
    if (stage === r.stage) {
      clearTimeout(r.deadline);
      r.deadline = 0;
    }
    if (stage.expanded) scheduleShelfClip(r);
  }
  function updateWordmark(r) {
    const stage = r.shown;
    if (!stage) return;
    const playing =
      shelfVideo?.parentElement === r.b &&
      shelfVideo.classList.contains("playing");
    const branded = Boolean(
      stage.plan.branded && !playing && stage.img.naturalWidth,
    );
    r.b.toggleAttribute("data-tv-branded", branded);
    r.mark.hidden = branded || !r.mark.naturalWidth;
    r.caption.hidden = branded || !r.mark.hidden;
  }
  // Keep a decoded catalogue cover available on a cold visit. Once visible,
  // keep that portrait through this focus stop while the Lounge edition warms.
  function prepareCover(r) {
    if (r.shown || r.cover || r.stage?.ready) return;
    // A cached final poster is already decoding. Don't build a second
    // image pair for the same request, or prefetch alternate covers far away.
    if (r.stage && !visibleCards.has(r)) return;
    const src =
      localCover(r.id, r.row ? "poster" : "search", poster(r.anchor)) ||
      detailsCache.get(r.id)?.gamePoster ||
      portraits.get(r.id) ||
      localCover(r.id, "boxshot", poster(r.anchor)) ||
      localCover(r.id, "search", poster(r.anchor)) ||
      netflixMedia(poster(r.anchor));
    if (!src || r.broken.has(src) ||
        (r.stage?.plan.src === src && !r.stage.plan.logo)) return;
    const img = image(src, "tv-card-image");
    const cover = {
      img,
      mark: image("", "tv-wordmark"),
      plan: { src, branded: true },
      expanded: false,
      ready: false,
    };
    r.cover = cover;
    img
      .decode()
      .then(() => {
        if (!r.b.isConnected || r.cover !== cover) return;
        cover.ready = true;
        queueReveal();
      })
      .catch(() => {
        if (r.cover !== cover) return;
        r.broken.add(src);
        r.cover = null;
      });
  }
  function limitWait(r) {
    if (r.deadline || r.timedOut || r.stage?.ready || !visibleCards.has(r))
      return;
    r.deadline = setTimeout(() => {
      r.deadline = 0;
      r.timedOut = true;
      paintCard(r);
    }, 6500);
  }
  const screenObserver = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const r = cardRecords.get(target);
      if (!r) continue;
      if (isIntersecting) {
        visibleCards.add(r);
        if (!r.shown && !r.coverDue)
          r.coverTimer = setTimeout(() => {
            r.coverDue = true;
            queueReveal();
          }, 160);
        paintCard(r);
        limitWait(r);
      } else {
        visibleCards.delete(r);
        clearTimeout(r.deadline);
        r.deadline = 0;
        clearTimeout(r.coverTimer);
        r.coverDue = false;
        r.holdCover = false;
        if (r.timedOut) {
          // Retry provisional choices in the background, retaining the displayed image.
          delete r.views[r.mode];
          r.stage = null;
          r.timedOut = false;
          if (nearCards.has(r)) paintCard(r);
        }
      }
    }
    queueReveal();
    pumpArtwork();
  });
  // Some landscape files contain a narrow poster on a flat canvas.
  // Count solid side columns, allowing for JPEG noise and off-centre placement.
  function insetPoster(img) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 32;
    try {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 64, 32);
      const p = ctx.getImageData(0, 0, 64, 32).data;
      function margin(edge, step) {
        let n = 0;
        for (; n < 42; n++) {
          let matches = 0;
          for (let y = 2; y < 30; y++) {
            const i = 4 * (64 * y + edge + n * step),
              ref = 4 * (64 * 15 + edge);
            if (
              p[i + 3] < 16 ||
              (Math.abs(p[i] - p[ref]) < 9 &&
                Math.abs(p[i + 1] - p[ref + 1]) < 9 &&
                Math.abs(p[i + 2] - p[ref + 2]) < 9)
            )
              matches++;
          }
          if (matches < 26) break;
        }
        return n;
      }
      const left = margin(0, 1),
        right = margin(63, -1);
      return left >= 4 && right >= 4 && left + right >= 21;
    } catch {
      return false;
    }
  }
  function prepareArt(r, expanded, preload = false) {
    const mode = expanded ? "wide" : "tile";
    if (!preload && r.mode !== mode) {
      r.mode = mode;
      r.timedOut = false;
      clearTimeout(r.deadline);
      r.deadline = 0;
      r.stage = r.views[mode] || null;
      r.holdCover = false;
      if (!expanded) r.b.removeAttribute("data-tv-wide");
      if (r.stage?.ready) showArt(r, r.stage);
      else if (!expanded && r.shown?.expanded && r.cover?.ready) {
        r.holdCover = visibleCards.has(r);
        showArt(r, r.cover);
      }
      queueReveal();
    }
    if (!preload) limitWait(r);
    if (
      !expanded &&
      r.views.tile?.plan.provisional &&
      (portraits.has(r.id) || detailsCache.get(r.id)?.gamePoster)
    ) {
      delete r.views.tile;
      if (!preload) r.stage = null;
    }
    if (r.views[mode]) {
      if (!preload && r.stage.ready && r.shown !== r.stage) queueReveal();
      return;
    }
    const baseUrl = poster(r.anchor);
    const edition = baseUrl && baseUrl.split("/").at(-1);
    const key =
      edition && r.id
        ? [
            r.id,
            r.row ? "shelf" : "search",
            expanded ? "wide3" : "portrait2",
            edition,
          ].join("|")
        : "";
    let hit = key && readyArt.get(key);
    if (
      hit &&
      (hit.until <= Date.now() ||
        r.broken.has(hit.plan.src) ||
        r.broken.has(hit.plan.logo))
    ) {
      readyArt.delete(key);
      hit = null;
    }
    let plan = hit?.plan;
    if (!plan) plan = chooseArt(r, expanded);
    if (!plan) return;
    const pic = image("", "tv-card-image"),
      mark = image("", "tv-wordmark");
    const stage = { mode, expanded, img: pic, mark, plan, ready: false };
    r.views[mode] = stage;
    if (!preload) r.stage = stage;
    const decode = (img, url) => {
      if (!url) return Promise.resolve();
      img.src = url;
      return img.decode();
    };
    const inspect = expanded && Boolean(netflixMedia(plan.src));
    if (inspect) pic.crossOrigin = "anonymous";
    let pixels = decode(pic, plan.src);
    if (inspect)
      pixels = pixels.catch(() => {
        pic.removeAttribute("crossorigin");
        return decode(pic, plan.src);
      });
    Promise.allSettled([pixels, decode(mark, plan.logo)]).then(
      ([artResult, logoResult]) => {
        if (!r.b.isConnected || r.views[mode] !== stage || stage.ready) return;
        const wrongShape =
          expanded &&
          artResult.status === "fulfilled" &&
          (pic.naturalWidth < pic.naturalHeight * 1.5 ||
            (inspect && insetPoster(pic)));
        if (
          wrongShape ||
          artResult.status === "rejected" ||
          logoResult.status === "rejected"
        ) {
          if (wrongShape) r.unsuitableWide.add(plan.src);
          if (artResult.status === "rejected") r.broken.add(plan.src);
          if (logoResult.status === "rejected") r.broken.add(plan.logo);
          if (readyArt.delete(key) && !saveTimer)
            saveTimer = setTimeout(saveArt, 350);
          delete r.views[mode];
          if (r.stage === stage) {
            r.stage = null;
            paintCard(r);
          }
          return;
        }
        stage.ready = true;
        if (r.stage === stage) {
          clearTimeout(r.deadline);
          r.deadline = 0;
        }
        if (
          key &&
          plan.cacheable &&
          !hit &&
          !r.timedOut &&
          allowedArt(plan.src)
        ) {
          boundSet(
            readyArt,
            key,
            { until: Date.now() + 24 * 60 * 60000, plan },
            320,
          );
          if (!saveTimer) saveTimer = setTimeout(saveArt, 350);
        }
        queueReveal();
      },
    );
  }
  function chooseArt(r, expanded) {
    const m = detailsCache.get(r.id);
    const usable = (src) => (src && !r.broken.has(src) ? src : "");
    const nativeImages = all("img", r.anchor);
    const nativePoster = nativeImages.find(
      (i) => i.naturalWidth > 30 && i.naturalHeight >= i.naturalWidth,
    );
    const original =
      usable(art(nativePoster)) ||
      usable(m?.gamePoster) ||
      usable(portraits.get(r.id));
    const base = usable(poster(r.anchor));
    const scene = usable(m?.scene?.src) ? m.scene : null;
    const still = usable(m?.still);
    const shelf = usable(localCover(r.id, "poster", base));
    const local = r.row ? shelf : usable(localCover(r.id, "search", base));
    const stock =
      usable(localCover(r.id, "boxshot", base)) ||
      usable(localCover(r.id, "search", base));
    const portrait = local || original || shelf || stock;
    // Keep each surface’s composed cover. Only a title lacking one needs a focal crop.
    const wide = usable(localCover(r.id, "wide", base));
    const useScene = scene && !portrait;
    if (!expanded) {
      r.frameSource = useScene && !scene.portraitFramed ? scene : null;
      if (r.frameSource) nextFrame();
    }
    const detected = useScene && frames.get(frameKey(scene));
    const point = detected || scene?.point || [0.5, 0.5];
    const inconclusive =
      r.frameSource && failedFrames.get(frameKey(scene)) > Date.now();
    const matchedScene = !!useScene;
    const front = matchedScene ? scene.src : portrait || still || base;
    const paired = expanded && wide;
    const nativeWide = nativeImages.find(
      (i) =>
        i.naturalWidth > i.naturalHeight &&
        i.naturalWidth > 50 &&
        usable(art(i)),
    );
    const bundledScene = expanded && usable(localCover(r.id, "scene", base));
    const bundledLogo = bundledScene && usable(localCover(r.id, "logo", base));
    const candidates = [
      paired,
      bundledScene,
      usable(m?.wideStill),
      ...(m?.wideAlternates || []).map(usable),
      art(nativeWide) || usable(r.anchor.dataset.tvFallbackPoster),
      !scene && still,
    ].filter((url) => url && !r.unsuitableWide.has(url));
    // When a focal crop is the only tile art, try a different full scene on focus.
    const landscape = candidates.find((url) => url !== front) || candidates[0];
    const src = expanded ? landscape : front;
    const branded =
      expanded && landscape
        ? src === paired || src === art(nativeWide)
        : !matchedScene &&
          !!front &&
          (front === portrait || (front === base && !scene));
    const crop = !expanded && !branded && point && scene && src === scene.src;
    const complete = expanded
      ? paired || (bundledScene && bundledLogo)
      : portrait;
    const waitingCollection =
      !complete &&
      !expanded &&
      !portrait &&
      m?.collections?.some((id) => !(collections.get(id) > Date.now()));
    const waitingFrame =
      !expanded && r.frameSource && !detected && !inconclusive;
    if (
      !r.timedOut &&
      !complete &&
      ((!m?.expires && r.id) || waitingFrame || waitingCollection)
    )
      return null;
    if (!src) return null;
    // The image, crop, and wordmark form a single presentation for this view.
    return {
      src: src || "",
      logo: branded ? "" : bundledLogo || usable(m?.logo) || "",
      branded,
      point: crop ? point : null,
      provisional: !expanded && !portrait,
      cacheable: Boolean(
        (expanded || portrait) &&
          (complete ||
            (m?.still && !m.failed && (src !== base || nativePoster))),
      ),
    };
  }
  function paintCard(r) {
    if (!r.b.isConnected) return;
    const expanded = r.b === selected || r === searchRecord,
      m = detailsCache.get(r.id);
    prepareArt(r, expanded);
    prepareCover(r);
    // Keep likely next selections warm without decoding a landscape for every poster.
    const focus = r.row ? selected : searchRecord?.b;
    if (visibleCards.has(r) && !r.timedOut &&
        (expanded || !r.b.previousElementSibling ||
         r.b.previousElementSibling === focus || r.b.nextElementSibling === focus)) {
      prepareArt(r, !expanded, true);
    }
    if (r.shown === r.stage && r.shown) updateWordmark(r);
    if (expanded && r.row) {
      const line = m?.line || "",
        synopsis = m?.synopsis || "";
      if (
        r.row.info.dataset.title !== r.id ||
        r.row.info.dataset.line !== line ||
        r.row.info.lastElementChild?.textContent !== synopsis
      ) {
        r.row.info.dataset.title = r.id;
        r.row.info.dataset.line = line;
        const metadata = node("strong", "", "tv-metadata");
        for (const [index, value] of line
          .split(/\s*•\s*/)
          .filter(Boolean)
          .entries()) {
          const tag = node("span");
          if (index) {
            const dot = node("i", " • ");
            dot.setAttribute("aria-hidden", "true");
            tag.append(dot);
          }
          tag.append(value);
          metadata.append(tag);
        }
        r.row.info.replaceChildren(metadata, node("p", synopsis));
      }
      scheduleShelfClip(r);
    }
  }
  // Keep a couple of shelves warm for reversals. Limit even a continuous
  // scroll, where the settle timer would otherwise never fire.
  const distant = new Set();
  let releaseTimer;
  function releaseDistantArt(keep = 0) {
    if (!keep) releaseTimer = 0;
    for (const r of distant) {
      if (distant.size <= keep) break;
      distant.delete(r);
      if (!r.b.isConnected || nearCards.has(r) || visibleCards.has(r) ||
          r.b === selected || r === searchRecord || r === activeRecord) continue;
      r.views = {};
      r.stage = r.shown = r.cover = r.scene = r.frameSource = null;
      r.img.removeAttribute("src");
      r.mark.removeAttribute("src");
      r.mark.hidden = true;
      r.caption.hidden = false;
      r.b.removeAttribute("data-tv-art-ready");
      r.b.removeAttribute("data-tv-branded");
    }
  }
  const artObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const r = cardRecords.get(entry.target);
        if (!r) continue;
        if (entry.isIntersecting) {
          distant.delete(r);
          nearCards.add(r);
          frameObserver.observe(r.b);
          paintCard(r);
        } else {
          nearCards.delete(r);
          frameObserver.unobserve(r.b);
          if (!r.shown?.expanded && r.mode !== "wide") delete r.views.wide;
          if (r.views.tile?.ready && r.cover !== r.shown) r.cover = null;
          if (r.shown || r.stage || r.cover) distant.add(r);
          if (r === activeRecord) stopShelfClip();
        }
      }
      if (distant.size) {
        if (distant.size > 16) releaseDistantArt(16);
        clearTimeout(releaseTimer);
        releaseTimer = setTimeout(releaseDistantArt, 2400);
      }
      pumpArtwork();
    },
    { rootMargin: "34% 18%", scrollMargin: "0px 40%" },
  );
  function forgetCard(r) {
    if (!r) return;
    distant.delete(r);
    nearCards.delete(r);
    clearTimeout(r.coverTimer);
    screenObserver.unobserve(r.b);
    visibleCards.delete(r);
    clearTimeout(r.deadline);
    queueReveal();
    artObserver.unobserve(r.b);
    frameObserver.unobserve(r.b);
    if (r === searchRecord) searchRecord = null;
    if (r === activeRecord) {
      stopShelfClip();
      activeRecord = null;
      selected = null;
    }
  }
  const collections = new Map();
  let collectionBusy = false;
  async function loadCollection(id) {
    collectionBusy = true;
    try {
      const response = await fetch("/browse/genre/" + id, {
        credentials: "omit",
        signal: AbortSignal.timeout(10000),
      });
      if (
        !response.ok ||
        new URL(response.url).pathname.split("/").filter(Boolean).at(-1) !== id
      )
        throw Error();
      rememberPosters(readNetflixBoxshots(await response.text()));
      boundSet(collections, id, Date.now() + 1800000, 120);
      for (const r of nearCards) paintCard(r);
    } catch {
      boundSet(collections, id, Date.now() + 60000, 120);
      for (const r of nearCards) paintCard(r);
    } finally {
      collectionBusy = false;
      pumpArtwork();
    }
  }
  function pumpArtwork() {
    nextFrame();
    if (watch() || document.hidden || (!available() && !modal)) return;
    // One visible title can supply the ready-made portraits for an entire row.
    if (!collectionBusy) {
      for (const r of new Set([
        searchRecord,
        activeRecord,
        ...visibleCards,
        ...nearCards,
      ])) {
        if (!r || (search && r.row)) continue;
        const id = detailsCache
          .get(r.id)
          ?.collections?.find((id) => !(collections.get(id) > Date.now()));
        if (
          !id ||
          portraits.has(r.id) ||
          localCover(r.id, "boxshot", poster(r.anchor)) ||
          localCover(r.id, r.row ? "poster" : "search", poster(r.anchor))
        )
          continue;
        loadCollection(id);
        break;
      }
    }
    const b = (searchRecord || activeRecord)?.b;
    const neighbors = [
      b?.nextElementSibling,
      b?.previousElementSibling,
      b?.nextElementSibling?.nextElementSibling,
    ].map((el) => el && cardRecords.get(el));
    const nextSelections = new Set([searchRecord, activeRecord, ...neighbors]);
    for (const r of new Set([...nextSelections, ...visibleCards, ...nearCards])) {
      if (running >= 3) break;
      if (!r?.b.isConnected || (search && r.row)) continue;
      // A resolved poster needs no public title page just to sit on a shelf.
      // Fetch its synopsis, clip and landscape as the selection approaches it.
      if (!nextSelections.has(r) && (r.b.previousElementSibling || !visibleCards.has(r)) &&
          r.views.tile?.plan.cacheable && !r.views.tile.plan.provisional) continue;
      // Prioritize the visible shelf. Only one speculative public HTML
      // response should be resident while a user moves between rows.
      if (!nextSelections.has(r) && running >= (visibleCards.has(r) ? 2 : 1)) continue;
      requestTitle(r.id, /^\/games?\//.test(r.anchor.pathname));
    }
  }
  function requestTitle(id, game = false) {
    if (
      !id ||
      pendingTitles.has(id) ||
      detailsCache.get(id)?.expires > Date.now()
    )
      return;
    pendingTitles.add(id);
    running++;
    loadTitle(id, game).finally(() => {
      pendingTitles.delete(id);
      running--;
      pumpArtwork();
    });
  }
  async function loadTitle(id, game) {
    try {
      const response = await fetch((game ? "/games/" : "/title/") + id, {
        credentials: "omit",
        signal: AbortSignal.timeout(13000),
      });
      if (
        !response.ok ||
        new URL(response.url).pathname.split("/").filter(Boolean).at(-1) !== id
      )
        throw Error();
      const m = readNetflixArtwork(await response.text(), id);
      if (!m.still && !m.logo && !m.synopsis) throw Error();
      rememberPosters(m.portraits);
      delete m.portraits;
      boundSet(
        detailsCache,
        id,
        // Detach extracted strings from the much larger public HTML response.
        { ...detailsCache.get(id), ...structuredClone(m), expires: Date.now() + 30 * 60 * 1000 },
        256,
      );
    } catch {
      boundSet(
        detailsCache,
        id,
        { ...detailsCache.get(id), failed: true, expires: Date.now() + 60000 },
        256,
      );
    }
    for (const r of nearCards) paintCard(r);
    if (activeRecord && !nearCards.has(activeRecord)) paintCard(activeRecord);
    if (modal) syncOverview();
  }
  function stopShelfClip() {
    clearTimeout(clipTimer);
    clipTimer = 0;
    if (shelfVideo) {
      shelfVideo.pause();
      shelfVideo.removeAttribute("src");
      shelfVideo.load();
      shelfVideo.remove();
      shelfVideo = null;
    }
  }
  function scheduleShelfClip(r) {
    const clip = detailsCache.get(r.id)?.clip;
    if (
      !clip ||
      !r.shown?.expanded ||
      r.shown !== r.stage ||
      shelfVideo ||
      clipTimer ||
      modal ||
      search ||
      document.hidden ||
      watch() ||
      !nearCards.has(r)
    )
      return;
    clipTimer = setTimeout(() => {
      clipTimer = 0;
      if (
        r.b !== selected ||
        !r.b.isConnected ||
        modal ||
        search ||
        document.hidden ||
        watch() ||
        !nearCards.has(r)
      )
        return;
      const video = node("video", "", "tv-card-clip");
      video.muted = true;
      video.playsInline = true;
      video.loop = true;
      shelfVideo = video;
      video.addEventListener(
        "playing",
        async () => {
          const stage = r.shown;
          const logo = detailsCache.get(r.id)?.logo;
          if (logo && !stage.mark.naturalWidth && !r.broken.has(logo)) {
            const mark = image(logo, "tv-wordmark");
            try {
              await mark.decode();
              if (shelfVideo !== video || r.stage !== stage) return;
              r.mark.replaceWith(mark);
              r.mark = stage.mark = mark;
            } catch {}
          }
          if (shelfVideo !== video || r.stage !== stage) return;
          video.classList.add("playing");
          paintCard(r);
        },
        {
          once: true,
        },
      );
      video.src = clip;
      r.b.insertBefore(video, r.mark);
      video.play().catch(() => {
        video.classList.remove("playing");
      });
    }, 2300);
  }
  let shelfFrame = 0, pageFrame = 0;
  function alignShelf(track, card, offset = 0) {
    const left = card.offsetLeft - track.firstElementChild.offsetLeft - offset;
    track.scrollTo({ left, behavior: "instant" });
  }
  // Measure the remaining distance from the focused item, not the original
  // scroll destination. The outgoing card and synopsis are still shrinking.
  function followSelection(track, card, movePage) {
    const section = track.parentElement;
    const x = card.offsetLeft - track.firstElementChild.offsetLeft - track.scrollLeft;
    const y = section.getBoundingClientRect().top - innerHeight * .12;
    const started = performance.now();
    const remaining = (now, duration) => reducedMotion.matches ? 0 :
      Math.pow(1 - Math.min(1, Math.max(0, now - started) / duration), 3);
    function pan(now) {
      shelfFrame = 0;
      if (card !== selected || !card.isConnected) return;
      const fraction = remaining(now, 280);
      alignShelf(track, card, x * fraction);
      if (fraction) shelfFrame = requestAnimationFrame(pan);
    }
    function scrollPage(now) {
      pageFrame = 0;
      if (selected?.parentElement !== track || !track.isConnected) return;
      const fraction = remaining(now, 340);
      const top = scrollY + section.getBoundingClientRect().top - innerHeight * .12;
      window.scrollTo({ top: Math.max(0, top - y * fraction), behavior: "instant" });
      if (fraction) pageFrame = requestAnimationFrame(scrollPage);
    }
    cancelAnimationFrame(shelfFrame);
    pan(started);
    if (movePage && (Math.abs(y) > 1 || pageFrame)) {
      cancelAnimationFrame(pageFrame);
      scrollPage(started);
    }
  }
  function activateCard(row, record) {
    leaveTab();
    const preview = one("[data-tv-preview-focus]");
    if (preview) delete preview.dataset.tvPreviewFocus;
    if (selected === record.b) {
      pumpArtwork();
      return;
    }
    stopShelfClip();
    const old = activeRecord;
    const sameRow = selected?.parentElement === row.track;
    selected?.removeAttribute("data-tv-active");
    if (!sameRow) selected?.closest("[data-tv-row]")?.removeAttribute("data-tv-selected-row");
    selected = record.b;
    selected.dataset.tvActive = "";
    const section = row.track.parentElement;
    if (!sameRow) section.dataset.tvSelectedRow = "";
    activeRecord = record;
    if (old) paintCard(old);
    paintCard(record);
    pumpArtwork();
    const index = Array.from(row.track.children).indexOf(selected);
    const movePage = document.activeElement === selected && (!sameRow || !pageFrame);
    followSelection(row.track, selected, movePage);
    if (index >= row.cards.size - 3) advanceShelf(row);
  }
  function navigate(el, key, scope) {
    const menu = el?.closest(".tv-overview-actions");
    if (menu && (key === "ArrowUp" || key === "ArrowDown")) {
      const actions = Array.from(menu.children).filter((a) => !a.hidden);
      const i = actions.findIndex((a) => a === el || a.contains(el));
      const next = actions[i + (key === "ArrowUp" ? -1 : 1)];
      if (next) {
        const target = next.matches("button") ? next : one("button", next);
        focus(target);
        followAction(menu, target);
        return true;
      }
    }
    if (
      detailMode === "credits" &&
      el?.matches(".tv-credit-pane") &&
      ["ArrowUp", "ArrowDown"].includes(key)
    ) {
      const step = key === "ArrowDown" ? 1 : -1;
      if (step > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
        focus(one(".tv-back", panel));
      else
        el.scrollBy({
          top: step * el.clientHeight * 0.65,
          behavior: behavior(),
        });
      return true;
    }
    if (scope !== document) return false;
    const track = el?.closest("[data-tv-shelf]");
    if (track) {
      const siblings = all("button", track),
        i = siblings.indexOf(el);
      if (key === "ArrowRight" || key === "ArrowLeft") {
        const target = siblings[i + (key === "ArrowRight" ? 1 : -1)];
        if (target) focus(target);
        else if (key === "ArrowRight")
          advanceShelf(rows.get(track.parentElement), true);
        return true;
      }
      const sections = all("[data-tv-row]"),
        idx = sections.indexOf(track.parentElement),
        next = sections[idx + (key === "ArrowDown" ? 1 : -1)];
      const target = next
        ? one(".tv-card", next)
        : key === "ArrowUp"
          ? featured() || currentTab()
          : null;
      if (target) {
        if (next) focus(target);
        else if (target.matches("[data-tv-preview]")) focusPreview(target);
        else {
          window.scrollTo({ top: 0, behavior: behavior() });
          focusTab(target);
        }
      }
      return true;
    }
    const header = el?.closest("[data-tv-nav]");
    const hero = featured();
    if (header) {
      if (key === "ArrowLeft" || key === "ArrowRight") {
        const tabs = all("button,a[href]", header);
        const next = tabs[tabs.indexOf(el) + (key === "ArrowRight" ? 1 : -1)];
        if (next?.closest(".tv-tabs")) focusTab(next);
        else if (next) {
          leaveTab();
          focus(next);
        }
        return true;
      }
      if (key === "ArrowDown") {
        const first = one("[data-tv-shelf] .tv-card");
        if (!hero && !first) return false;
        leaveTab();
        if (hero) focusPreview(hero);
        else focus(first);
        return true;
      }
    }
    if (hero && (hero === el || hero.contains(el))) {
      if (key === "ArrowUp") {
        delete hero.dataset.tvPreviewFocus;
        focusTab(currentTab());
        return true;
      }
      if (key === "ArrowDown") {
        const first = one("[data-tv-shelf] .tv-card");
        if (first) {
          focus(first);
          activateCard(
            rows.get(first.closest("[data-tv-row]")),
            cardRecords.get(first),
          );
        }
        return true;
      }
    }
    return false;
  }
  let searchRecord = null;
  function sizeSearchRow(grid) {
    if (!grid?.matches(".tv-results-grid")) return;
    const buttons = Array.from(grid.children),
      chosen = searchRecord?.b;
    const index = chosen?.hasAttribute("data-tv-wide")
      ? buttons.indexOf(chosen)
      : -1;
    const start = index - (index % 4);
    for (let i = 0; i < buttons.length; i++)
      buttons[i].toggleAttribute(
        "data-tv-neighbor",
        index >= 0 && i !== index && i >= start && i < start + 4,
      );
  }
  function selectResult(record) {
    if (record === searchRecord) return;
    const old = searchRecord;
    searchRecord = record;
    if (old) {
      paintCard(old);
      sizeSearchRow(old.b.parentElement);
    }
    if (record) {
      paintCard(record);
      pumpArtwork();
    }
  }
  function openSearch() {
    if (!available()) return false;
    stopShelfClip();
    if (search) {
      focus(one("input", search));
      return true;
    }
    search = ui(node("section"), "data-tv-search-page");
    search.setAttribute("aria-label", "Search Netflix");
    const root = main() || document;
    if (location.pathname !== "/search") {
      recommendations = nativeLinks(root);
      searchCategories = all("section.carousel-row", root)
        .map((r) => ({
          name: content(one("h2", r)),
          section: r,
          links: nativeLinks(r),
        }))
        .filter((c) => c.links.length > 1)
        .slice(0, 6);
    }
    const left = node("aside"),
      form = node("form"),
      input = node("input");
    input.type = "text";
    input.enterKeyHint = "search";
    input.placeholder = "Search";
    input.setAttribute("aria-label", "Search titles");
    input.value = currentQuery();
    form.append(input);
    left.append(form);
    const pad = node("div", "", "tv-keys");
    left.append(pad);
    const results = node("div", "", "tv-results");
    search.append(left, results);
    for (const event of ["pointermove", "focusin"])
      results.addEventListener(event, (e) => {
        if (event === "pointermove" && !e.movementX && !e.movementY) return;
        const b = e.target.closest(".tv-poster");
        if (b) selectResult(cardRecords.get(b));
      });
    results.addEventListener("pointerleave", () =>
      selectResult(
        document.activeElement?.matches(".tv-poster")
          ? cardRecords.get(document.activeElement)
          : null,
      ),
    );
    results.addEventListener("focusout", (e) => {
      if (!e.relatedTarget?.closest(".tv-poster")) selectResult(null);
    });

    const requestMore = (event) => {
      const last = results.querySelector(".tv-results-grid > :last-child");
      if (!last || detailNode()) return;
      if (
        event.type === "focusin"
          ? !Array.from(results.querySelector(".tv-results-grid").children)
              .slice(-8)
              .includes(event.target)
          : results.scrollTop <= 0 ||
            last.getBoundingClientRect().top >
              results.getBoundingClientRect().bottom +
                results.clientHeight * 0.45
      )
        return;
      const category = searchCategories.find(
        (c) => c.name === search.dataset.category,
      );
      if (category?.section?.isConnected) {
        advanceShelf(rows.get(category.section));
        return;
      }
      if (location.pathname !== "/search") return;
      const root = main();
      if (
        !root ||
        performance.now() - (results.lastPageRequest ?? -Infinity) < 650
      )
        return;
      results.lastPageRequest = performance.now();
      const next = all("button", root).find(
        (b) =>
          !b.closest("[data-tv-ui]") &&
          /^(?:see|show|load) more(?: titles| results)?$/i.test(label(b)),
      );
      if (next && !next.disabled) next.click();
      else
        nativeLinks(root)
          .at(-1)
          ?.scrollIntoView({ block: "end", behavior: "instant" });
    };
    results.addEventListener("scroll", requestMore, { passive: true });
    results.addEventListener("focusin", requestMore);
    let digits = false;
    const keys = () => {
      pad.replaceChildren();
      for (const ch of digits ? "1234567890" : "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
        button(
          ch,
          () => {
            const end = input.selectionEnd ?? input.value.length;
            input.setRangeText(
              ch.toLowerCase(),
              input.selectionStart ?? end,
              end,
              "end",
            );
            changed();
          },
          pad,
        );
      }
      button(
        "Space",
        () => {
          input.setRangeText(
            " ",
            input.selectionStart,
            input.selectionEnd,
            "end",
          );
          changed();
        },
        pad,
      );
      const del = button(
        "⌫",
        () => {
          const end = input.selectionEnd;
          input.setRangeText(
            "",
            Math.min(
              input.selectionStart,
              end === input.selectionStart ? Math.max(0, end - 1) : end,
            ),
            end,
            "end",
          );
          changed();
        },
        pad,
      );
      del.setAttribute("aria-label", "Delete character");
      button(
        digits ? "ABC" : "123",
        () => {
          digits = !digits;
          keys();
          focus(one("button", pad));
        },
        pad,
      );
      const go = button("Search", () => submit(), pad);
      go.classList.add("tv-submit");
    };
    const submit = () => {
      const query = input.value.trim();
      clearTimeout(searchFallback);
      if (!query) {
        refreshSearch();
        return;
      }
      let field = nativeSearch();
      if (field) {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(field, query);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
      searchFallback = setTimeout(
        () => {
          if (
            search &&
            input.value.trim() === query &&
            (location.pathname !== "/search" || currentQuery() !== query)
          )
            location.assign("/search?" + new URLSearchParams({ q: query }));
        },
        field ? 850 : 0,
      );
    };
    const changed = () => {
      search.removeAttribute("data-category");
      clearTimeout(searchTimer);
      clearTimeout(searchFallback);
      if (!input.value.trim()) {
        refreshSearch();
        return;
      }
      searchTimer = setTimeout(submit, 340);
    };
    const categories = node("div", "", "tv-categories");
    for (const c of searchCategories)
      button(
        c.name,
        () => {
          clearTimeout(searchTimer);
          clearTimeout(searchFallback);
          input.value = "";
          search.dataset.category = c.name;
          refreshSearch();
        },
        categories,
      );
    left.append(categories);
    keys();
    input.addEventListener("input", changed);
    form.onsubmit = (e) => {
      e.preventDefault();
      submit();
    };
    document.body.append(search);
    document.documentElement.dataset.tvSearching = "";
    lastScroll = scrollY;
    refreshSearch();
    focus(one("button", pad));
    return true;
  }
  function closeSearch(leave) {
    clearTimeout(searchTimer);
    clearTimeout(searchFallback);
    if (search)
      for (const b of all(".tv-poster", search)) forgetCard(cardRecords.get(b));
    search?.remove();
    search = null;
    delete document.documentElement.dataset.tvSearching;
    if (leave && location.pathname === "/search") location.assign("/browse");
    else {
      window.scrollTo({ top: lastScroll, behavior: "instant" });
      one("[data-tv-search]")?.focus();
    }
  }
  function refreshSearch() {
    if (!search) return;
    const results = one(".tv-results", search),
      input = one("input", search);
    const category = searchCategories.find(
      (c) => c.name === search.dataset.category,
    );
    const isResults =
      !category &&
      input.value.trim() &&
      location.pathname === "/search" &&
      currentQuery();
    const root = main() || one("#appMountPoint") || document;
    const links = category
      ? rows.get(category.section)?.cards.size
        ? Array.from(rows.get(category.section).cards.values(), (r) =>
            titleId(r.anchor) === r.id ? r.anchor : r.fallback,
          )
        : category.links
      : !isResults && recommendations.length
        ? recommendations
        : nativeLinks(root);
    const unique = new Map();
    for (const a of links) {
      const id = titleId(a) || a.href;
      if (!unique.has(id)) unique.set(id, a);
    }
    const key =
      (category?.name || (isResults ? currentQuery() : "")) +
      "|" +
      Array.from(unique.values(), (a) => a.href + poster(a)).join("|");
    if (results.dataset.key === key) return;
    results.dataset.key = key;
    const heading = node(
        "h2",
        category?.name ||
          (isResults ? currentQuery() : "Your Search Recommendations"),
        isResults ? "tv-search-term" : "",
      ),
      grid = node("div", "", "tv-results-grid");
    const edition = category?.name || (isResults ? currentQuery() : "");
    const existing = new Map(
      all(".tv-poster", results).map((b) => [b.dataset.title, b]),
    );
    const oldGrid = one(".tv-results-grid", results);
    const container = oldGrid || grid;
    if (!oldGrid) results.replaceChildren(heading, grid);
    else one("h2", results).replaceWith(heading);
    results.querySelector("p")?.remove();
    if (results.dataset.edition !== edition) {
      results.scrollTop = 0;
      results.dataset.edition = edition;
    }
    let previous = null;
    for (const [id, a] of unique) {
      let b = existing.get(id);
      if (b) {
        existing.delete(id);
        const record = cardRecords.get(b);
        record.anchor = a;
        if (nearCards.has(record)) paintCard(record);
      } else {
        b = button(
          "",
          () => openTitle(cardRecords.get(b).anchor),
          container,
          "tv-poster",
        );
        b.dataset.title = id;
        const name = tileName(a);
        b.setAttribute("aria-label", name);
        const caption = node("span", name);
        b.append(caption);
        makeCardImages(b, a, caption, null);
      }
      const slot = previous
        ? previous.nextElementSibling
        : container.firstElementChild;
      if (slot !== b) container.insertBefore(b, slot);
      previous = b;
    }
    for (const b of existing.values()) {
      forgetCard(cardRecords.get(b));
      b.remove();
    }
    sizeSearchRow(container);
    if (!unique.size && isResults)
      results.append(
        node(
          "p",
          one("[data-uia*=no-results],.noResults")?.textContent ||
            "No titles to show.",
        ),
      );
  }
  function rememberDetails() {
    const line = all(
      ".videoMetadata--line .year,.videoMetadata--line .duration,.maturity-number",
      modal,
    )
      .slice(0, 3)
      .map(content)
      .join("  •  ");
    const synopsis = content(one(".preview-modal-synopsis", modal));
    const id = new URLSearchParams(location.search).get("jbv");
    if (id && synopsis) {
      const tile = nativeLinks(main() || document).find(
        (a) => new URL(a.href).searchParams.get("jbv") === id,
      );
      if (tile)
        detailsCache.set(id, {
          ...detailsCache.get(id),
          line: detailsCache.get(id)?.line || line,
          synopsis,
        });
    }
    return { line, synopsis };
  }
  function seasonName() {
    return (
      content(one(".allEpisodeSelector-season-label", modal)).replace(
        /:\s*$/,
        "",
      ) ||
      content(one(".episodeSelector-dropdown .dropdown-toggle", modal)) ||
      "Episodes"
    );
  }
  let resumeTarget = "",
    resumeText = "";
  function episodePlayLabel(play) {
    const target = play?.href || "";
    if (resumeTarget !== target) {
      resumeTarget = target;
      resumeText = "";
    }
    const episode = one(".episode-item.current", modal);
    const index = content(episode && one(".titleCard-title_index", episode));
    const season = seasonName();
    if (index && /^\d+$/.test(index) && season !== "Episodes") {
      if (/^(?:Part|Season|Volume|Book)\s+\d+$/i.test(season))
        resumeText = "Play " + season + ", Episode " + index;
      else {
        const ordinal = seasonOptions.findIndex((s) => s.name === season) + 1;
        resumeText = ordinal
          ? "Season " + ordinal + ", Episode " + index
          : "Episode " + index;
      }
    }
    return resumeText || content(play) || "Play";
  }
  function menuOptions() {
    return all(".episodeSelector-dropdown [role=menuitem]", modal).filter((e) =>
      one(".episodeSelector--option", e),
    );
  }
  function readSeasons() {
    if (!one(".episodeSelector-dropdown .dropdown-toggle", modal)) return;
    const options = menuOptions();
    if (!options.length) return;
    seasonOptions = options.map((el) => {
      const copy = one(".episodeSelector--option", el).cloneNode(true);
      const count = content(
        one(".episodeSelector--option-label-numEpisodes", copy),
      ).replace(/[()]/g, "");
      one(".episodeSelector--option-label-numEpisodes", copy)?.remove();
      return { name: content(copy), count };
    });
    one(".episodeSelector-dropdown .dropdown-toggle", modal)?.click();
  }
  function chooseSeason(name) {
    let toggle = one(".episodeSelector-dropdown .dropdown-toggle", modal);
    if (!toggle) return;
    if (!menuOptions().length) toggle.click();
    requestAnimationFrame(() => {
      const option = menuOptions().find((el) => content(el).startsWith(name));
      if (option) option.click();
      schedule();
    });
  }
  let autoAllowed = false,
    idleTimer = 0,
    defaultFocus = null;
  function cancelIdle() {
    clearTimeout(idleTimer);
    idleTimer = 0;
    panel?.removeAttribute("data-tv-fading");
  }
  function idleReady() {
    return (
      autoAllowed &&
      detailMode === "overview" &&
      panel?.isConnected &&
      !watch() &&
      !document.hidden &&
      document.hasFocus() &&
      defaultFocus === document.activeElement &&
      !one("[data-netflix-lounge]")?.shadowRoot?.querySelector("dialog[open]")
    );
  }
  function restartIdle() {
    cancelIdle();
    if (!idleReady()) return;
    idleTimer = setTimeout(() => {
      if (!idleReady()) return;
      panel.dataset.tvFading = "";
      idleTimer = setTimeout(() => {
        if (idleReady()) {
          autoAllowed = false;
          defaultFocus.click();
        } else cancelIdle();
      }, 750);
    }, 11250);
  }
  function syncOverview() {
    if (detailMode !== "overview" || !panel) return;
    const focused = document.activeElement;
    const menu = focused?.closest(".tv-overview-actions");
    if (menu && menu.lastAction !== focused) followAction(menu, focused);
    const id =
      new URLSearchParams(location.search).get("jbv") || activeRecord?.id;
    const m = detailsCache.get(id);
    const play = one("a.playLink,[data-uia=play-button]", modal);
    // The signed-in season picker supplies the order of named story arcs.
    const seasonToggle = one(
      ".episodeSelector-dropdown .dropdown-toggle",
      modal,
    );
    if (
      seasonToggle &&
      !seasonOptions.length &&
      !/^(?:Part|Season|Volume|Book)\s+\d+$/i.test(seasonName())
    ) {
      if (menuOptions().length) readSeasons();
      else if (!requestedSeasons) {
        requestedSeasons = true;
        seasonToggle.click();
        schedule();
      }
    }
    if (play && defaultFocus) {
      const text = episodePlayLabel(play);
      meaningful(one("span", defaultFocus), text);
      defaultFocus.setAttribute("aria-label", text);
    }
    const e = one("[data-tv-episodes]", panel);
    if (e) e.hidden = !one(".episodeSelector", modal);
    const meta = one(".tv-title-meta", panel);
    if (meta && m?.overviewLine) meaningful(one("span", meta), m.overviewLine);
    const synopsis = one(".tv-title-synopsis", panel);
    if (synopsis)
      meaningful(
        synopsis,
        m?.synopsis || content(one(".preview-modal-synopsis", modal)),
      );
    const credits = one(".tv-credits", panel);
    if (credits) {
      const lines = new Map();
      for (const group of all(
        '[data-uia="previewModal--tags-person"]',
        modal,
      )) {
        const key = content(one(".previewModal--tags-label", group)).replace(
          /:$/,
          "",
        );
        const list = all(".tag-item", group)
          .slice(0, 3)
          .map((el) => content(el).replace(/,\s*$/, ""))
          .filter(Boolean);
        if (key && list.length && !lines.has(key))
          lines.set(key, list.join(", "));
      }
      if (m?.cast) lines.set("Cast", m.cast);
      if (m?.director) lines.set("Director", m.director);
      meaningful(
        credits,
        [...lines]
          .slice(0, 2)
          .map(([key, text]) => key + ": " + text)
          .join("\n"),
      );
    }
    const add = one("[data-tv-list]", panel),
      nativeList = listControl();
    add.hidden = !nativeList;
    if (nativeList) {
      const saved = /added|remove/.test(nativeList.dataset.uia);
      const text = saved ? "Remove from My List" : "Add to My List";
      if (add.getAttribute("aria-label") !== text) {
        add.setAttribute("aria-label", text);
        add.replaceChildren(
          tvIcon(saved ? "check" : "plus"),
          node("span", text),
        );
      }
    }
    const rating = one("[data-uia=thumbs-rate-button]", modal);
    const ratings = one(".tv-ratings", panel);
    ratings.hidden = !rating;
    const glyph =
      rating?.querySelector("[data-icon]")?.getAttribute("data-icon") || "";
    for (const b of ratings.children)
      b.setAttribute(
        "aria-pressed",
        String(
          /Fill/i.test(glyph) &&
            glyph.startsWith(
              { down: "ThumbsDown", up: "ThumbsUpFill", wayup: "ThumbsUpTwo" }[
                b.dataset.vote
              ],
            ),
        ),
      );
    showRating(meta, glyph);
    const backing = one(".tv-overview-art", panel);
    const still =
      m?.still ||
      art(
        one(
          ".playerModel--player__storyArt,.videoMerchPlayer--boxart-wrapper img",
          modal,
        ),
      );
    if (still && backing.getAttribute("src") !== still) backing.src = still;
    const nativeVideo = one(".previewModal--player_container video", modal);
    const nativePlaying =
      nativeVideo &&
      !nativeVideo.paused &&
      nativeVideo.readyState >= 2 &&
      nativeVideo.currentTime > 0;
    backing.hidden = !!nativePlaying;
    let fallback = one(".tv-overview-clip", panel);
    if (nativePlaying) {
      if (fallback) {
        fallback.pause();
        fallback.remove();
      }
      return;
    }
    if (m?.clip && !fallback) {
      fallback = node("video", "", "tv-overview-clip");
      fallback.muted = true;
      fallback.playsInline = true;
      fallback.loop = true;
      fallback.src = m.clip;
      backing.after(fallback);
      fallback.play().catch(() => {});
    }
  }
  document.addEventListener(
    "click",
    (event) => {
      if (event.target.closest?.("[data-uia=billboard-more-info]"))
        autoAllowed = true;
    },
    true,
  );
  for (const event of [
    "pointermove",
    "pointerdown",
    "keydown",
    "wheel",
    "focusin",
  ])
    document.addEventListener(
      event,
      () => {
        if (detailMode === "overview") restartIdle();
      },
      true,
    );
  addEventListener("blur", () => {
    cancelIdle();
    stopShelfClip();
  });
  addEventListener("focus", () => {
    restartIdle();
    if (activeRecord) paintCard(activeRecord);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelIdle();
      stopShelfClip();
    } else {
      pumpArtwork();
      restartIdle();
    }
  });
  document.addEventListener(
    "playing",
    (event) => {
      if (event.target.matches?.(".previewModal--player_container video"))
        syncOverview();
    },
    true,
  );

  function listControl() {
    return one(
      ".buttonControls--container [data-uia^=add-to-my-list],.buttonControls--container [data-uia=remove-from-my-list]",
      modal,
    );
  }
  function titleAction(parent, text, icon, action, cls = "tv-action") {
    const b = button("", action, parent, cls);
    b.setAttribute("aria-label", text);
    b.append(tvIcon(icon), node("span", text));
    return b;
  }
  async function vote(button, value) {
    const owner = modal;
    const trigger = one("[data-uia=thumbs-rate-button]", owner);
    if (!trigger) return;
    trigger.dispatchEvent(
      new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
    );
    if (trigger.getAttribute("aria-expanded") !== "true")
      trigger.focus({ preventScroll: true });
    for (let n = 0; n < 16 && modal === owner && button.isConnected; n++) {
      const popup =
        document.getElementById(trigger.getAttribute("aria-controls")) ||
        one("[data-uia=thumbs-selection-popover]");
      const choice =
        popup &&
        one(
          '[data-uia="thumbs-' +
            value +
            '-button"],[data-uia="thumbs-' +
            value +
            '-rated-button"]',
          popup,
        );
      if (choice) {
        choice.click();
        one("[data-uia=thumbs-menu-close]", popup)?.click();
        button.focus({ preventScroll: true });
        schedule();
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    button.focus({ preventScroll: true });
  }
  function showRating(meta, glyph) {
    const vote =
      /Fill/i.test(glyph) &&
      (/ThumbsUpTwo/.test(glyph)
        ? "love"
        : /ThumbsUp/.test(glyph)
          ? "like"
          : /ThumbsDown/.test(glyph)
            ? "dislike"
            : "");
    if (!meta || (meta.dataset.vote || "") === (vote || "")) return;
    meta.dataset.vote = vote || "";
    one("svg", meta)?.remove();
    if (vote) {
      const icon = tvIcon(vote);
      icon.removeAttribute("aria-hidden");
      icon.setAttribute("role", "img");
      icon.setAttribute(
        "aria-label",
        { love: "Loved", like: "Liked", dislike: "Disliked" }[vote],
      );
      meta.prepend(icon);
    }
  }
  function followAction(menu, button) {
    const rows = [...menu.children].filter((el) => !el.hidden);
    const index = rows.findIndex((row) => row.contains(button));
    if (index < 0) return;
    menu.lastAction = button;
    const audioIndex = rows.findIndex((row) =>
      row.hasAttribute("data-tv-audio"),
    );
    const first = rows[Math.max(0, index - Math.max(1, audioIndex - 1))];
    const top = first.offsetTop - rows[0].offsetTop;
    menu.scrollTo({ top, behavior: behavior() });
  }
  function setMode(mode) {
    cancelIdle();
    defaultFocus = null;
    if (!modal) return;
    fromOverview = mode === "episodes" && detailMode === "overview";
    detailMode = mode;
    panel?.remove();
    panel = ui(node("section"), "data-tv-title");
    panel.dataset.view = mode;
    panel.setAttribute(
      "aria-label",
      mode === "episodes" ? "Episodes" : "Title details",
    );
    modal.append(panel);
    panel.addEventListener("pointermove", (e) => {
      if (!e.movementX && !e.movementY) return;
      const b = e.target.closest("button");
      if (b && document.activeElement !== b) b.focus({ preventScroll: true });
    });
    loadedSeason = "";
    const { line, synopsis } = rememberDetails();
    const left = node("aside", "", "tv-title-rail");
    const logo = art(one(".previewModal--player-titleTreatment-logo", modal));
    if (logo) left.append(image(logo, "tv-title-logo"));
    else left.append(node("h1", tileNameFromModal()));
    const metadata = detailsCache.get(
      new URLSearchParams(location.search).get("jbv") || activeRecord?.id,
    );
    const meta = node("p", "", "tv-title-meta");
    meta.append(node("span", metadata?.overviewLine || line));
    left.append(meta);
    showRating(
      meta,
      one("[data-uia=thumbs-rate-button] [data-icon]", modal)?.getAttribute(
        "data-icon",
      ) || "",
    );
    const play = one("a.playLink,[data-uia=play-button]", modal),
      episodes = one(".episodeSelector", modal);
    if (mode === "overview") {
      panel.append(image("", "tv-overview-art"));
      left.append(node("p", synopsis, "tv-title-synopsis"));
      left.append(node("p", "", "tv-credits"));
      const ratings = node("div", "", "tv-ratings");
      ratings.setAttribute("role", "group");
      ratings.setAttribute("aria-label", "Rate this title");
      for (const [value, icon, text] of [
        ["down", "dislike", "Dislike"],
        ["up", "like", "Like"],
        ["wayup", "love", "Love"],
      ]) {
        const b = button("", () => vote(b, value), ratings);
        b.dataset.vote = value;
        b.setAttribute("aria-label", text);
        b.title = text;
        b.append(tvIcon(icon));
      }
      const actions = node("div", "", "tv-overview-actions");
      left.append(actions);
      actions.append(ratings);
      actions.addEventListener("focusin", (e) =>
        followAction(actions, e.target),
      );
      const begin = (audio = false) => {
        const current = one("a.playLink,[data-uia=play-button]", modal);
        if (!current) return;
        if (audio)
          requestPlayerAudio(current.href || current.closest("a")?.href);
        autoAllowed = false;
        cancelIdle();
        current.click();
      };
      defaultFocus = titleAction(
        actions,
        episodePlayLabel(play),
        "play",
        () => begin(),
        "tv-action tv-play",
      );
      const b = titleAction(actions, "More Episodes", "episodes", () =>
        setMode("episodes"),
      );
      b.dataset.tvEpisodes = "";
      b.hidden = !episodes;
      titleAction(actions, "Audio & Subtitles", "audio", () =>
        begin(true),
      ).dataset.tvAudio = "";
      titleAction(actions, "Add to My List", "plus", () => {
        listControl()?.click();
        requestAnimationFrame(syncOverview);
      }).dataset.tvList = "";
      titleAction(actions, "Credits & More Info", "info", () =>
        setMode("credits"),
      ).dataset.tvCreditsAction = "";
    } else if (mode === "credits") {
      const section = node("div", "", "tv-credit-pane");
      section.append(node("h2", "Credits & More Info"));
      const groups = new Map();
      for (const group of all(".previewModal--tags", modal)) {
        const label = content(one(".previewModal--tags-label", group)).replace(
          /:$/,
          "",
        );
        const names = all(".tag-item", group)
          .map(content)
          .join(" ")
          .trim()
          .replace(/,$/, "");
        if (label && names && names.length > (groups.get(label)?.length || 0))
          groups.set(label, names);
      }
      const m = detailsCache.get(
        new URLSearchParams(location.search).get("jbv") || activeRecord?.id,
      );
      if (m?.cast && !groups.has("Cast")) groups.set("Cast", m.cast);
      if (m?.director && !groups.has("Director"))
        groups.set("Director", m.director);
      for (const [name, value] of groups)
        section.append(node("h3", name), node("p", value));
      if (synopsis) section.append(node("p", synopsis));
      section.tabIndex = 0;
      panel.append(section);
    } else {
      const actions = node("div", "", "tv-rail-actions");
      button("More Info", () => setMode("overview"), actions);
      if (play) button(episodePlayLabel(play), () => play.click(), actions);
      left.append(actions);
      const seasons = node("div", "", "tv-seasons");
      seasons.dataset.tvSeasons = "";
      left.append(seasons);
      const right = node("div", "", "tv-episode-pane");
      right.append(node("h2"), node("div", "", "tv-episode-list"));
      panel.append(right);
    }
    panel.prepend(left);
    const back = button(
      "Back",
      () => {
        if (
          detailMode === "credits" ||
          (detailMode === "episodes" && fromOverview)
        )
          setMode("overview");
        else one(".previewModal-closebtn", modal)?.click();
      },
      panel,
      "tv-back",
    );
    back.prepend(node("span", "B"));
    renderEpisodes();
    syncOverview();
    requestAnimationFrame(() => {
      const target = one(
        ".tv-play,.tv-episode,.tv-action,.tv-rail-actions button,.tv-credit-pane",
        panel,
      );
      (mode === "episodes"
        ? one(".tv-episode", panel) || target
        : target
      )?.focus({ preventScroll: true });
      restartIdle();
    });
  }
  function tileNameFromModal() {
    return (
      one(".previewModal--player-titleTreatment-logo", modal)?.alt ||
      sourceTile?.getAttribute("aria-label") ||
      "Title details"
    );
  }
  let lastExpansion = "";
  function renderEpisodes() {
    if (!modal || !panel || detailMode !== "episodes") return;
    const toggle = one(".episodeSelector-dropdown .dropdown-toggle", modal);
    if (!requestedSeasons && !seasonOptions.length && toggle) {
      requestedSeasons = true;
      if (!menuOptions().length) toggle.click();
    }
    readSeasons();
    const season = seasonName(),
      source = all(".episode-item", modal);
    const expand = one(
      '.episodeSelector button[data-uia=section-expand],.episodeSelector button[aria-label="expand section" i]',
      modal,
    );
    // The native toggle is reused for collapsing. Only activate the expanding state.
    if (
      expand &&
      !/collapse/i.test(label(expand)) &&
      expand.getAttribute("aria-expanded") !== "true" &&
      lastExpansion !== season + "|" + source.length
    ) {
      lastExpansion = season + "|" + source.length;
      expand.click();
    }
    const sig = [
      season,
      seasonOptions.map((x) => x.name).join("|"),
      ...source.map(
        (e) =>
          content(one(".titleCard-title_text", e)) +
          art(one(".titleCard-imageWrapper img", e)),
      ),
    ].join("|");
    if (loadedSeason === sig) return;
    const firstEpisodes = !one(".tv-episode", panel);
    loadedSeason = sig;
    const sidebar = one("[data-tv-seasons]", panel),
      heading = one(".tv-episode-pane h2", panel),
      list = one(".tv-episode-list", panel);
    const activePosition = Array.from(list.children).indexOf(
      document.activeElement,
    );
    const previousSeason = heading.firstChild?.textContent;
    const focusedSeason = document.activeElement?.closest(
      "[data-tv-seasons] button",
    )?.dataset.season;
    sidebar.replaceChildren();
    for (const opt of seasonOptions.length
      ? seasonOptions
      : [{ name: season, count: "" }]) {
      const b = button("", () => chooseSeason(opt.name), sidebar);
      b.dataset.season = opt.name;
      b.append(node("span", opt.name), node("small", opt.count));
      b.toggleAttribute("data-current", opt.name === season);
    }
    heading.replaceChildren(node("span", season));
    const rating = one(".episodeSelector-container .maturity-rating", modal);
    if (rating)
      heading.append(
        node("small", [...rating.children].map(content).join("  ")),
      );
    list.replaceChildren();
    for (const [i, episode] of source.entries()) {
      const b = button("", () => episode.click(), list, "tv-episode");
      const shot = node("div", "", "tv-shot"),
        img = image(art(one(".titleCard-imageWrapper img", episode)));
      img.loading = "lazy";
      shot.append(img);
      const index = seasonOptions.findIndex((s) => s.name === season);
      shot.append(
        node(
          "b",
          (index >= 0 ? "S" + (index + 1) + ": " : "") +
            "E" +
            (content(one(".titleCard-title_index", episode)) || String(i + 1)),
        ),
      );
      const info = node("div");
      info.append(
        node("strong", content(one(".titleCard-title_text", episode))),
        node("p", content(one(".titleCard-synopsis", episode))),
        node("small", content(one(".titleCard-duration", episode))),
      );
      b.append(shot, info);
    }
    if (previousSeason !== season) one(".tv-episode-pane", panel).scrollTop = 0;
    const restore = focusedSeason
      ? all("button", sidebar).find((b) => b.dataset.season === focusedSeason)
      : list.children[activePosition];
    if (restore) restore.focus({ preventScroll: true });
    else if (firstEpisodes && list.firstChild)
      list.firstChild.focus({ preventScroll: true });
  }
  function updateDetail() {
    const live = detailNode();
    if (live !== modal) {
      panel?.remove();
      panel = null;
      modal = live;
      detailMode = "";
      seasonOptions = [];
      lastExpansion = "";
      resumeTarget = "";
      resumeText = "";
      requestedSeasons = false;
      fromOverview = false;
      cancelIdle();
      if (!live) autoAllowed = false;
      if (!live && sourceTile?.isConnected)
        sourceTile.focus({ preventScroll: true });
    }
    if (!modal) return;
    if (
      !panel &&
      one(".previewModal--detailsMetadata", modal) &&
      one(".previewModal--player-titleTreatment-logo, a.playLink", modal)
    ) {
      stopShelfClip();
      requestTitle(new URLSearchParams(location.search).get("jbv"));
      setMode("overview");
    } else if (panel) {
      const rail = one(".tv-title-rail", panel),
        src = art(one(".previewModal--player-titleTreatment-logo", modal));
      if (src && rail && !one(".tv-title-logo", rail)) {
        one("h1", rail)?.remove();
        rail.prepend(image(src, "tv-title-logo"));
      }
      renderEpisodes();
      syncOverview();
    }
  }
  // Netflix lays out preview captions inside a smaller safe area than playback.
  // Scale the native cues as a group so profile styling and cue timing survive.
  function sizeCaptions() {
    const selector =
      '.player-timedtext-text-container span[style*="font-size"]';
    const guid =
      window.netflix?.reactContext?.models?.userInfo?.data?.profileGuid;
    const key =
      typeof guid === "string" && guid ? "lounge.captionHeight." + guid : null;
    if (watch()) {
      const cue = key && one(".watch-video " + selector);
      if (cue && innerHeight > 0) {
        const ratio = parseFloat(getComputedStyle(cue).fontSize) / innerHeight;
        if (
          ratio > 0.008 &&
          ratio < 0.15 &&
          sessionStorage.getItem(key) !== String(ratio)
        )
          sessionStorage.setItem(key, String(ratio));
      }
      return;
    }
    if (!modal || detailMode !== "overview") return;
    const layer = one(
      ".previewModal--player_container .player-timedtext",
      modal,
    );
    const cue = layer && one(selector, layer);
    const width = layer?.getBoundingClientRect().width;
    if (!cue || !width) return;
    const fullscreenSize = key && Number(sessionStorage.getItem(key));
    const hero = one("[data-uia=billboard] " + selector);
    const measured =
      fullscreenSize ||
      (hero && parseFloat(getComputedStyle(hero).fontSize) / innerHeight);
    const font = parseFloat(getComputedStyle(cue).fontSize);
    const factor =
      measured && font ? (measured * innerHeight) / font : innerWidth / width;
    const group = cue.closest(".player-timedtext-text-container");
    const center =
      group.offsetLeft +
      group.offsetWidth / 2 +
      layer.getBoundingClientRect().left;
    const fit =
      (2 * Math.min(innerWidth - center, center)) /
      Math.max(1, group.offsetWidth);
    const scale = Math.min(4, Math.max(0.5, factor), Math.max(1, fit * 0.95));
    layer.style.setProperty("--tv-caption-scale", String(scale));
  }
  function sync() {
    queue = 0;
    updateProfileGate();
    sizeCaptions();
    if (watch()) {
      stopShelfClip();
      autoAllowed = false;
      cancelIdle();
      leaveTab();
      nav?.remove();
      nav = null;
      if (search) closeSearch(false);
      return;
    }
    setupNavigation();
    if (nav && !detailNode() && !search) setupPreview();

    updateDetail();
    if (!available()) {
      if (search) closeSearch(false);
      return;
    }
    if (location.pathname === "/search" && !search && !modal) openSearch();
    if (
      lastPath === "/search" &&
      location.pathname !== "/search" &&
      !modal &&
      search
    )
      closeSearch(false);
    lastPath = location.pathname;
    if (search) refreshSearch();
    if (modal || location.pathname === "/search") return;
    for (const section of all(
      "section.carousel-row,section[data-uia^=carousel-row-section]",
    ))
      updateRow(section, false);
  }
  function schedule() {
    if (!queue) queue = requestAnimationFrame(sync);
  }
  function markShelf(target) {
    const row = rows.get(target.closest?.("[data-tv-row]"));
    if (row) row.dirty = true;
    return row;
  }
  const observer = new MutationObserver((changes) => {
    for (const c of changes) {
      if (c.target.closest?.("[data-tv-ui]")) continue;
      if (c.type === "childList" && ![...c.addedNodes, ...c.removedNodes].some(
        (n) => n.nodeType === 1 && !n.hasAttribute("data-tv-ui"),
      )) continue;
      const row = markShelf(c.target);
      if (row || !["href", "alt", "aria-label"].includes(c.attributeName)) schedule();
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["src", "srcset", "data-icon", "aria-pressed", "href", "alt", "aria-label"],
  });
  addEventListener("resize", () => {
    for (const section of all("[data-tv-row]")) markShelf(section);
    schedule();
  });
  addEventListener("popstate", schedule);
  window.navigation?.addEventListener("currententrychange", schedule);
  document.addEventListener(
    "load",
    (e) => {
      if (
        e.target.matches?.(
          "[data-uia=carousel-scroller] img,.episode-item img,[data-uia=billboard-logo]",
        )
      ) {
        markShelf(e.target);
        schedule();
      }
    },
    true,
  );
  schedule();
  return {
    available,
    openSearch,
    scope: () => (panel?.isConnected ? panel : search),
    back: drawerBack,
    navigate,
  };
}
