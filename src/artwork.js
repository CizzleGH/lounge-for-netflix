function netflixMedia(raw) {
  if (!raw) return "";
  try {
    const url = new URL(
      raw
        .replace(/\\x([a-f\d]{2})/gi, (_, hex) =>
          String.fromCharCode(parseInt(hex, 16)),
        )
        .replace(/&amp;/g, "&"),
    );
    return url.protocol === "https:" &&
      /(^|\.)nflx(?:img|so)\.(net|com)$/.test(url.hostname)
      ? url.href
      : "";
  } catch {
    return "";
  }
}

// Netflix genre rows explicitly identify portrait art as BOXSHOT on each title edge.
function readNetflixBoxshots(html) {
  const shots = new Map();
  for (const match of html.matchAll(
    /"__typename":"LolomoDefaultRowEntitiesEdge","unifiedEntity":\{"__ref":"(?:Show|Movie):\{[^}]{0,40}?"\s*:(\d+)\}"\},"artwork\(([^)]{0,380})\)":"?\{"__typename":"Image","url":"([^"]+)"/g,
  )) {
    if (!match[2].includes("BOXSHOT")) continue;
    const url = netflixMedia(match[3]);
    if (url && !shots.has(match[1])) shots.set(match[1], url);
  }
  return shots;
}
function publicGraphData(html) {
  const literal = html.match(
    /netflix\.reactContext\.models\.graphql\s*=\s*JSON\.parse\('((?:\\.|[^'\\])*)'\)/,
  )?.[1];
  if (!literal) return {};
  try {
    return JSON.parse(
      literal.replace(/\\(\\|'|x[\da-f]{2}|u[\da-f]{4})/gi, (_, esc) =>
        esc.length === 1
          ? esc
          : String.fromCharCode(parseInt(esc.slice(1), 16)),
      ),
    ).data;
  } catch { return {}; }
}

// The game page stores cover roles on the game's own linked supplementals.
function readGameCovers(html, id) {
  try {
    const data = publicGraphData(html);
    const game = data["Game:" + JSON.stringify({ gameId: Number(id) })];
    if (!game) return {};
    const links =
      Object.entries(game).find(([key]) =>
        key.startsWith("supplementalVideosList("),
      )?.[1]?.edges || [];
    const sources = {};
    for (const entity of [
      game,
      ...links.map((edge) => data[edge.node?.__ref]),
    ]) {
      for (const [k, v] of Object.entries(entity || {})) {
        if (!k.startsWith("artwork(") || !v?.url) continue;
        const { artworkType, dimension } = JSON.parse(k.slice(8, -1)).params;
        const url = netflixMedia(v.url),
          width = dimension?.width || 0;
        if (
          url &&
          (!sources[artworkType] || width > sources[artworkType].width)
        )
          sources[artworkType] = { url, width };
      }
    }
    return {
      poster: sources.GAME_CLOUD_BOXART_VERTICAL?.url,
      scene: sources.BILLBOARD?.url,
      alternate: sources.GAME_ART_HORIZONTAL?.url,
    };
  } catch {
    return {};
  }
}
// Some series pages label their newest season as both latestYear and startDate.
// Original broadcast years for those editions, keyed by Netflix series ID.
// Cross-checked against the corresponding premiere records at TVmaze.
const seriesPremieres = {
  70304252: 2011, // Blue Exorcist
  70204981: 2009, // Fullmetal Alchemist: Brotherhood
  80995578: 2000, // Hajime no Ippo
  80135674: 2016, // My Hero Academia
  81249833: 2019, // Vinland Saga
  81054853: 2022, // Cyberpunk: Edgerunners
  81742615: 2022, // Weak Hero
  81061734: 2020, // Sweet Home
  81040344: 2021, // Squid Game
  70300472: 2011, // Hunter x Hunter (2011)
};
/* Read public title artwork as data. The page's scripts are never executed. */
function readNetflixArtwork(html, id) {
  const clean = (value) =>
    String(value || "")
      .replace(/[\u2066-\u2069]/g, "")
      .trim();
  function attr(tag, key) {
    return (
      tag?.match(new RegExp("\\s" + key + '\\s*=\\s*"([^"]*)"', "i"))?.[1] || ""
    );
  }
  // The public page includes a branded portrait for each related title, keyed by its own video ID.
  const portraits = new Map();
  for (const m of html.matchAll(
    /"videoId":(\d+),"title":"(?:\\.|[^"\\])*","boxshot300":\{([^}]*?(?:"focalPoint":\{[^}]*\}[^}]*)?)\}/g,
  )) {
    const src = netflixMedia(m[2].match(/"url":"([^"]+)"/)?.[1]);
    if (src) portraits.set(m[1], src);
  }
  let schema = {};
  for (const m of html.matchAll(
    /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data = JSON.parse(m[1]);
      if (
        [data["@type"]]
          .flat()
          .some((t) => ["Movie", "TVSeries", "VideoGame"].includes(t)) &&
        new URL(data.url).pathname.split("/").at(-1) === id
      ) {
        schema = data;
        break;
      }
    } catch {}
  }
  const meta = Array.from(html.matchAll(/<meta\b[^>]+>/gi), (m) => m[0]);
  const og = (key) =>
    attr(
      meta.find((t) => attr(t, "property") === "og:" + key),
      "content",
    );
  const game = [schema["@type"]].flat().includes("VideoGame");
  const gameCovers = game ? readGameCovers(html, id) : {};
  const gameImages = game
    ? [...html.matchAll(/<img\b[^>]+>/gi)].map((m) => m[0])
    : [];
  const gameMark = gameImages.find((tag) =>
    /title logo$/i.test(attr(tag, "alt")),
  );
  const gameBackdrop = gameImages.find(
    (tag) => attr(tag, "srcset") && netflixMedia(attr(tag, "src")),
  );
  const logo =
    netflixMedia(attr(gameMark, "src")) ||
    netflixMedia(
      html.match(/"logoStackCropped350":\{[\s\S]{0,1000}?"url":"([^"]+)"/)?.[1],
    );
  const end = html.indexOf('data-uia="title-info-synopsis-talent"');
  const lists =
    end >= 0
      ? [
          ...html
            .slice(Math.max(0, end - 3200), end)
            .matchAll(/<ul\b[^>]*>([\s\S]*?)<\/ul>/gi),
        ]
      : [];
  const labels = [
    ...(lists.at(-1)?.[1] || "").matchAll(/<li\b[^>]*>([^<>]*)<\/li>/gi),
  ].map((m) => clean(m[1]));
  const year =
    labels.find((s) => /^\d{4}$/.test(s)) ||
    clean(schema.startDate || schema.datePublished).slice(0, 4);
  const duration = clean(schema.duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/i);
  const runtime = duration
    ? [duration[1] && duration[1] + "h", duration[2] && duration[2] + "m"]
        .filter(Boolean)
        .join(" ")
    : "";
  const length =
    labels.find((s) =>
      /\b(?:Parts?|Seasons?|Series|Limited Series)\b|\d+[hm](?:\s|$)/i.test(s),
    ) ||
    (schema.numberOfSeasons
      ? schema.numberOfSeasons +
        " " +
        (Number(schema.numberOfSeasons) === 1 ? "Season" : "Seasons")
      : runtime);
  const rating = clean(schema.contentRating);
  const genre =
    labels.find(
      (s) =>
        s !== year &&
        s !== length &&
        s !== rating &&
        !/^\d+\s+Episodes?$/i.test(s) &&
        !/^(?:TV-|PG|R$|NR$)/.test(s),
    ) || clean([schema.genre].flat()[0]);
  const kind = game
    ? "Game"
    : { TVSeries: "Show", Movie: "Movie" }[schema["@type"]] || "";
  const previewTag = html.match(
    /<video\b[^>]*data-uia="hero-billboard-video"[^>]*>/i,
  )?.[0];
  // Read dimensions and focal point from the same rendition as the URL.
  function billboard(field) {
    const raw = html.match(
      new RegExp('"' + field + '":(\\{(?:[^{}]|\\{[^{}]*\\})*\\})'),
    )?.[1];
    if (!raw) return null;
    try {
      const info = JSON.parse(raw.replace(/\\x([a-f\d]{2})/gi, "\\u00$1"));
      const src = netflixMedia(info.url);
      if (!src || !info.width || !info.height) return null;
      const point = info.focalPoint;
      return {
        src,
        key: info.key,
        width: info.width,
        height: info.height,
        point:
          point &&
          [point.x, point.y].every(
            (n) => Number.isFinite(n) && n >= 0 && n <= 1,
          )
            ? [point.x, point.y]
            : null,
      };
    } catch {
      return null;
    }
  }
  const primary = billboard("billboardOrStoryArt960");
  const large = billboard("billboardOrStoryArt1280");
  // The 1280 rendition can belong to a separate trailer in the supplemental section.
  const scene =
    primary &&
    large &&
    primary.key &&
    primary.key === large.key &&
    large.width > primary.width
      ? large
      : primary;
  // These web billboards place a group or a mirror in the middle. Tune the
  // portrait focus for this exact composition; a new Netflix variant uses its own point.
  const portraitFocus = {
    "BILLBOARD|584d6831-bbc7-11f1-953b-12fffdbc75c5|en": [0.2, 0.3], // Beerus, left of the central flare
    "BILLBOARD|276fe9f3-2959-11f1-b534-0affde59d1c1|en": [0.6, 0.52], // Black Phone mask and separate logo
    "BILLBOARD|4a7d1a50-9a98-11e9-a153-0afb182e9800|en": [0.77, 0.38], // Miles in the mirror
    "BILLBOARD|79eb53a0-2afe-11ef-872a-0e6d9172fdfd|en": [0.855, 0.34], // Naruto on the right
    "BILLBOARD|7642a4d0-8964-11f1-af8a-0ecbdfd10a73|en": [0.635, 0.5], // Steel Ball Run's inset cover
  };
  if (scene && portraitFocus[scene.key]) {
    scene.point = portraitFocus[scene.key];
    scene.portraitFramed = true;
  }
  // Trailer stills belong to this title and are composed for widescreen display.
  const trailerStill = netflixMedia(
    html.match(
      /"trailers":\{"__typename":"SupplementalsConnection","edges":\[\{"__typename":"SupplementalEdge","node":\{"__typename":"Supplemental","artwork":\{"__typename":"Image","url":"([^"]+)"/,
    )?.[1],
  );
  const insetCover =
    scene?.key === "BILLBOARD|7642a4d0-8964-11f1-af8a-0ecbdfd10a73|en";
  const genreEdges =
    html.match(
      /"genres":\{"__typename":"GenreConnection","edges":\[([^\]]*)\]/,
    )?.[1] || "";
  const collections = game
    ? []
    : [
        ...new Set(
          [...genreEdges.matchAll(/"genreId":(\d+)/g)].map((m) => m[1]),
        ),
      ].slice(0, 4);
  return {
    collections,
    gamePoster: gameCovers.poster,
    wideStill:
      gameCovers.scene ||
      netflixMedia(attr(gameBackdrop, "src")) ||
      (!insetCover && scene?.width >= scene?.height * 1.5 && scene.src) ||
      trailerStill ||
      "",
    wideAlternates: [
      gameCovers.alternate,
      trailerStill,
      netflixMedia(schema.trailer?.thumbnailUrl),
      !game && !insetCover && billboard("eclipseBillboardRedux1920")?.src,
      !game && billboard("merchStill300")?.src,
    ].filter(Boolean),
    scene:
      scene ||
      (gameBackdrop
        ? { src: gameCovers.scene || netflixMedia(attr(gameBackdrop, "src")) }
        : null),
    still:
      scene?.src ||
      netflixMedia(attr(gameBackdrop, "src")) ||
      netflixMedia(og("image")) ||
      netflixMedia(schema.image),
    logo,
    clip: netflixMedia(attr(previewTag, "src")),
    overviewLine: [
      seriesPremieres[id] ||
        clean(schema.startDate || schema.datePublished).match(/^\d{4}/)?.[0] ||
        year,
      genre,
      length,
      rating,
    ]
      .filter(Boolean)
      .join("  •  "),
    line: [kind, genre, year, length, rating].filter(Boolean).join("  •  "),
    synopsis:
      schema.description ||
      og("description")
        .replace(/&amp;/g, "&")
        .replace(/&#x27;|&#39;/g, "'"),
    cast: Array.isArray(schema.actors)
      ? schema.actors
          .slice(0, 3)
          .map((p) => p.name)
          .filter(Boolean)
          .join(", ")
      : "",
    director: Array.isArray(schema.directors)
      ? schema.directors
          .slice(0, 2)
          .map((p) => p.name)
          .filter(Boolean)
          .join(", ")
      : "",
    portraits,
  };
}
