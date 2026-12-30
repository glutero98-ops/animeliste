// ===== Verbindung zu AniList (Anime-Datenbank) =====
const API = "https://graphql.anilist.co";

const FELDER = `id idMal type chapters volumes synonyms startDate { year } episodes duration format season seasonYear status genres countryOfOrigin
  title { romaji english } coverImage { large } nextAiringEpisode { episode airingAt }`;

const FORMAT = { TV: "TV", TV_SHORT: "TV kurz", MOVIE: "Film", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Musik", MANGA: "Manga", NOVEL: "Light Novel", ONE_SHOT: "Kurzgeschichte" };
const GENRE = {
  Action: "Action", Adventure: "Abenteuer", Comedy: "Komödie", Drama: "Drama", Ecchi: "Ecchi", Fantasy: "Fantasy",
  Horror: "Horror", "Mahou Shoujo": "Magical Girl", Mecha: "Mecha", Music: "Musik", Mystery: "Mystery",
  Psychological: "Psychologisch", Romance: "Romantik", "Sci-Fi": "Sci-Fi", "Slice of Life": "Alltag",
  Sports: "Sport", Supernatural: "Übernatürlich", Thriller: "Thriller",
};
const SENDESTATUS = {
  FINISHED: "Komplett erschienen", RELEASING: "Läuft gerade", NOT_YET_RELEASED: "Noch nicht erschienen",
  CANCELLED: "Eingestellt", HIATUS: "Macht Pause",
};
const SAISON = { WINTER: "Winter", SPRING: "Frühling", SUMMER: "Sommer", FALL: "Herbst" };

class ApiFehler extends Error {
  constructor(text, art, warten) { super(text); this.art = art; this.warten = warten || 0; }
}

// Schickt eine Abfrage. Mit teilweise=true kommt auch ein nur teilweise gelungenes Ergebnis zurück.
async function abfragen(query, variables, { token, teilweise } = {}) {
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  let res;
  try {
    res = await fetch(API, { method: "POST", headers, body: JSON.stringify({ query, variables }) });
  } catch {
    throw new ApiFehler("Keine Verbindung. Bist du online?", "offline");
  }
  if (res.status === 429) {
    throw new ApiFehler("Zu viele Anfragen. Bitte warte eine Minute.", "limit", Number(res.headers.get("Retry-After")) || 60);
  }
  const antwort = await res.json().catch(() => null);
  const fehler = antwort?.errors;
  if (token && (res.status === 401 || fehler?.some(f => f.status === 401 || /invalid token|unauthorized/i.test(f.message || "")))) {
    throw new ApiFehler("Die Anmeldung bei AniList ist abgelaufen. Bitte verbinde dich neu.", "anmeldung");
  }
  if (teilweise && antwort?.data) return antwort.data;
  if (!res.ok || fehler || !antwort?.data) {
    throw new ApiFehler(`AniList antwortet gerade nicht richtig (Fehler ${res.status}).`, "server");
  }
  return antwort.data;
}

// AniList-Ergebnis → unser eigenes Format
function umwandeln(m) {
  if (m.type === "MANGA") return {
    id: "m" + m.id, // eigene Nummern, weil sich Anime und Manga bei MyAnimeList überschneiden
    alId: m.id,
    art: "manga",
    titel: m.title.english || m.title.romaji,
    titelOriginal: m.title.romaji,
    namen: (m.synonyms || []).filter(n => /[a-z]/i.test(n)).slice(0, 25),
    bild: m.coverImage?.large || "",
    typ: m.countryOfOrigin === "KR" && m.format === "MANGA" ? "Manhwa" : FORMAT[m.format] || m.format || "",
    jahr: m.startDate?.year || null,
    folgenGesamt: m.chapters || null, // bei Manga: Kapitel
    baendeGesamt: m.volumes || null,
    genres: m.genres || [],
    sendestatus: m.status || "",
    naechste: null,
  };
  return {
    id: m.idMal || "al" + m.id,
    alId: m.id,
    titel: m.title.english || m.title.romaji,
    titelOriginal: m.title.romaji,
    bild: m.coverImage?.large || "",
    typ: FORMAT[m.format] || m.format || "",
    jahr: m.seasonYear || null,
    folgenGesamt: m.episodes || null,
    dauer: m.duration || null,
    genres: m.genres || [],
    sendestatus: m.status || "",
    naechste: m.nextAiringEpisode ? { folge: m.nextAiringEpisode.episode, zeit: m.nextAiringEpisode.airingAt * 1000 } : null,
  };
}

async function sucheTitel(auswahl, seite, manga) {
  const arten = {
    suche: ["search: $suche, sort: SEARCH_MATCH", "$suche: String"],
    saison: ["season: $saison, seasonYear: $jahr, sort: POPULARITY_DESC", "$saison: MediaSeason, $jahr: Int"],
    trend: ["sort: TRENDING_DESC", ""],
    beliebt: ["sort: POPULARITY_DESC", ""],
    beste: ["sort: SCORE_DESC", ""],
  };
  const [filter, parameter] = arten[auswahl.art];
  const d = await abfragen(`query ($seite: Int${parameter ? ", " + parameter : ""}) {
    Page(page: $seite, perPage: 30) { pageInfo { hasNextPage } media(${filter}, ${manga ? "type: MANGA, format_not: NOVEL" : "type: ANIME"}, isAdult: false) { ${FELDER} } }
  }`, { seite, suche: auswahl.suche, saison: auswahl.saison, jahr: auswahl.jahr });
  return { titel: d.Page.media.map(umwandeln), weitere: d.Page.pageInfo.hasNextPage };
}

async function holeDetails(alId) {
  const d = await abfragen(`query ($id: Int) { Media(id: $id) { ${FELDER}
    description(asHtml: false) averageScore siteUrl
    studios(isMain: true) { nodes { name } }
    staff(sort: RELEVANCE, perPage: 6) { edges { role node { name { full } } } }
    relations { edges { relationType node { type isAdult ${FELDER} } } }
    recommendations(sort: RATING_DESC, perPage: 12) { nodes { mediaRecommendation { type isAdult ${FELDER} } } }
  } }`, { id: alId });
  const m = d.Media;
  const manga = m.type === "MANGA", gleicheArt = x => x && x.type === m.type && !x.isAdult;
  const BEZIEHUNG = { PREQUEL: "Vorgänger", SEQUEL: "Fortsetzung", SIDE_STORY: "Nebengeschichte", PARENT: "Hauptserie", SPIN_OFF: "Ableger", ALTERNATIVE: "Andere Version", SUMMARY: "Zusammenfassung", ADAPTATION: "Umsetzung", SOURCE: "Vorlage" };
  const artName = x => (x.type === "ANIME" ? "Anime" : FORMAT[x.format] || "Manga");
  const bezug = e => (e.node.type === m.type ? BEZIEHUNG[e.relationType] : `${artName(e.node)}${e.node.type === "MANGA" && e.relationType === "SOURCE" ? " (Vorlage)" : ""}`);
  return {
    eintrag: umwandeln(m),
    // Beschreibung kommt teils mit HTML: nur den reinen Text übernehmen
    text: new DOMParser().parseFromString((m.description || "").replace(/<br\s*\/?>/gi, "\n"), "text/html").body.textContent.replace(/\n{3,}/g, "\n\n").trim(),
    schnitt: m.averageScore,
    studio: manga ? [...new Set(m.staff.edges.filter(e => /story|art|original creator/i.test(e.role) && !/assist|translat|letter|touch/i.test(e.role)).map(e => e.node.name.full))].join(", ") : m.studios.nodes.map(s => s.name).join(", "),
    link: `https://anilist.co/${manga ? "manga" : "anime"}/${m.id}`,
    verwandt: m.relations.edges.filter(e => e.node && !e.node.isAdult && BEZIEHUNG[e.relationType]).map(e => ({ ...umwandeln(e.node), hinweis: bezug(e) })),
    empfohlen: m.recommendations.nodes.map(n => n.mediaRecommendation).filter(gleicheArt).map(umwandeln),
  };
}

// Lädt Titel samt allen verknüpften Teilen (Anime, Manga, Fortsetzungen) → Map(id → Titel)
async function holeNetz(ids) {
  const netz = new Map(), gefragt = new Set();
  let offen = [...new Set(ids)];
  for (let runde = 0; offen.length && runde < 6 && netz.size < 1500; runde++) {
    for (let i = 0; i < offen.length; i += 50) {
      const teil = offen.slice(i, i + 50);
      for (const id of teil) gefragt.add(id);
      const d = await abfragen(`query ($n: [Int]) { Page(perPage: 50) { media(id_in: $n) { id type format status isAdult countryOfOrigin synonyms startDate { year month }
        title { romaji english } coverImage { large } relations { edges { relationType node { id isAdult } } } } } }`, { n: teil });
      for (const m of d.Page.media) netz.set(m.id, m);
    }
    offen = [...new Set([...netz.values()].flatMap(m => m.relations.edges).filter(e => e.node && !e.node.isAdult && FRANCHISE_BEZIEHUNG.includes(e.relationType) && !gefragt.has(e.node.id)).map(e => e.node.id))];
  }
  return netz;
}

// Aktuelle Daten (Folgenzahl, nächste Folge …) für viele Titel auf einmal.
// MyAnimeList-Nummern (idMal_in) gibt es doppelt, deshalb dort nur Anime.
async function holeViele(nummern, art = "id_in") {
  const alle = [];
  for (let i = 0; i < nummern.length; i += 50) {
    const d = await abfragen(`query ($n: [Int]) { Page(perPage: 50) { media(${art}: $n${art === "idMal_in" ? ", type: ANIME" : ""}) { ${FELDER} } } }`, { n: nummern.slice(i, i + 50) });
    alle.push(...d.Page.media.map(umwandeln));
  }
  return alle;
}
