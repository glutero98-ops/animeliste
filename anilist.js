// ===== Verbindung zu AniList (Anime-Datenbank) =====
const API = "https://graphql.anilist.co";

const FELDER = `id idMal episodes duration format season seasonYear status genres
  title { romaji english } coverImage { large } nextAiringEpisode { episode airingAt }`;

const FORMAT = { TV: "TV", TV_SHORT: "TV kurz", MOVIE: "Film", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Musik" };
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

async function sucheAnime(auswahl, seite) {
  const arten = {
    suche: ["search: $suche, sort: SEARCH_MATCH", "$suche: String"],
    saison: ["season: $saison, seasonYear: $jahr, sort: POPULARITY_DESC", "$saison: MediaSeason, $jahr: Int"],
    trend: ["sort: TRENDING_DESC", ""],
  };
  const [filter, parameter] = arten[auswahl.art];
  const d = await abfragen(`query ($seite: Int${parameter ? ", " + parameter : ""}) {
    Page(page: $seite, perPage: 30) { pageInfo { hasNextPage } media(${filter}, type: ANIME, isAdult: false) { ${FELDER} } }
  }`, { seite, suche: auswahl.suche, saison: auswahl.saison, jahr: auswahl.jahr });
  return { anime: d.Page.media.map(umwandeln), weitere: d.Page.pageInfo.hasNextPage };
}

async function holeDetails(alId) {
  const d = await abfragen(`query ($id: Int) { Media(id: $id, type: ANIME) { ${FELDER}
    description(asHtml: false) averageScore siteUrl
    studios(isMain: true) { nodes { name } }
    relations { edges { relationType node { type isAdult ${FELDER} } } }
    recommendations(sort: RATING_DESC, perPage: 12) { nodes { mediaRecommendation { type isAdult ${FELDER} } } }
  } }`, { id: alId });
  const m = d.Media;
  const nurAnime = x => x && x.type === "ANIME" && !x.isAdult;
  const BEZIEHUNG = { PREQUEL: "Vorgänger", SEQUEL: "Fortsetzung", SIDE_STORY: "Nebengeschichte", PARENT: "Hauptserie", SPIN_OFF: "Ableger", ALTERNATIVE: "Andere Version", SUMMARY: "Zusammenfassung" };
  return {
    anime: umwandeln(m),
    // Beschreibung kommt teils mit HTML: nur den reinen Text übernehmen
    text: new DOMParser().parseFromString((m.description || "").replace(/<br\s*\/?>/gi, "\n"), "text/html").body.textContent.replace(/\n{3,}/g, "\n\n").trim(),
    schnitt: m.averageScore,
    studio: m.studios.nodes.map(s => s.name).join(", "),
    link: "https://anilist.co/anime/" + m.id,
    verwandt: m.relations.edges.filter(e => nurAnime(e.node) && BEZIEHUNG[e.relationType]).map(e => ({ ...umwandeln(e.node), hinweis: BEZIEHUNG[e.relationType] })),
    empfohlen: m.recommendations.nodes.map(n => n.mediaRecommendation).filter(nurAnime).map(umwandeln),
  };
}

// Aktuelle Daten (Folgenzahl, nächste Folge …) für viele Anime auf einmal
async function holeViele(nummern, art = "id_in") {
  const alle = [];
  for (let i = 0; i < nummern.length; i += 50) {
    const d = await abfragen(`query ($n: [Int]) { Page(perPage: 50) { media(${art}: $n, type: ANIME) { ${FELDER} } } }`, { n: nummern.slice(i, i + 50) });
    alle.push(...d.Page.media.map(umwandeln));
  }
  return alle;
}
