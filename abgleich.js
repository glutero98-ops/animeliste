// ===== Abgleich zwischen Geräten über AniList =====
// Jedes Gerät merkt sich den Stand vom letzten Abgleich ("basis"). Daran erkennt es,
// was hier und was auf dem anderen Gerät geändert wurde, und führt beides zusammen.

const NACH_ANILIST = { schaue: "CURRENT", geplant: "PLANNING", fertig: "COMPLETED", pausiert: "PAUSED", abgebrochen: "DROPPED" };
const VON_ANILIST = { CURRENT: "schaue", REPEATING: "schaue", PLANNING: "geplant", COMPLETED: "fertig", PAUSED: "pausiert", DROPPED: "abgebrochen" };

const leerWert = f => (f === "notiz" ? "" : 0);
const wert = (e, f) => e[f] ?? leerWert(f);
// Gelesene Bände gibt es nur bei Manga
const felderFuer = (e, felder) => felder.filter(f => f !== "baende" || e.art === "manga");

// Gekaufte Bände kennt AniList nicht. Mit Zustimmung stehen sie als letzte Zeile in der Notiz.
function bereiche(zahlen) {
  const teile = [];
  for (const n of [...new Set(zahlen)].sort((a, b) => a - b)) {
    const l = teile.at(-1);
    if (l && n === l[1] + 1) l[1] = n; else teile.push([n, n]);
  }
  return teile.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
}
function notizMitBaenden(a) {
  return [a.notiz || "", a.gekauft?.length ? "Gekaufte Bände: " + bereiche(a.gekauft) : ""].filter(Boolean).join("\n");
}
function trenneNotiz(text) {
  const m = (text || "").match(/(?:^|\n)Gekaufte Bände: ([\d, -]+)\s*$/);
  if (!m) return { notiz: text || "", gekauft: [] };
  const gekauft = m[1].split(",").flatMap(t => {
    const [a, b = a] = t.split("-").map(Number);
    return a > 0 && b >= a && b < 1000 ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [];
  });
  return { notiz: text.slice(0, m.index), gekauft };
}

// Reine Rechenfunktion ohne Netz, damit sie sich gut testen lässt.
// liste: eigene Einträge, fern: {alId: Eintrag bei AniList}, basis: {alId: Stand vom letzten Mal},
// geloescht: {alId: Zeitpunkt}, felder: welche Felder abgeglichen werden
function planeAbgleich({ liste, fern, basis, geloescht, felder: alleFelder }) {
  const neu = [], senden = [], entfernen = [], neueBasis = {}, verschwunden = [];
  const gesehenIds = new Set();
  const stand = (e, felder) => Object.fromEntries(felder.map(f => [f, wert(e, f)]));

  for (const alt of liste) {
    if (!alt.alId || gesehenIds.has(alt.alId)) { neu.push(alt); continue; }
    gesehenIds.add(alt.alId);
    const a = { ...alt }, r = fern[a.alId], b = basis[a.alId], felder = felderFuer(a, alleFelder);

    if (!r) {
      const geaendert = b && felder.some(f => b[f] !== undefined && wert(a, f) !== b[f]);
      if (b && !geaendert) { verschwunden.push(a); continue; } // auf dem anderen Gerät gelöscht
      neu.push(a);
      senden.push({ alId: a.alId, felder: stand(a, felder) });
      continue;
    }

    const fernNeuer = r.aktualisiert > (a.geaendert || 0);
    const aenderungen = {};
    for (const f of felder) {
      const l = wert(a, f), w = wert(r, f);
      if (l === w) continue;
      let nimmFern;
      if (b && b[f] !== undefined) {
        const hier = l !== b[f], dort = w !== b[f];
        nimmFern = dort && (!hier || fernNeuer);
      } else {
        nimmFern = fernNeuer;
        // Beim ersten Verbinden nie eine Bewertung oder Notiz durch "nichts" ersetzen
        if (f === "bewertung" || f === "notiz") {
          if (w === leerWert(f)) nimmFern = false;
          else if (l === leerWert(f)) nimmFern = true;
        }
      }
      if (nimmFern) a[f] = w; else aenderungen[f] = l;
    }
    if (felder.some(f => wert(a, f) !== wert(alt, f))) a.geaendert = Math.max(a.geaendert || 0, r.aktualisiert);
    if (Object.keys(aenderungen).length) senden.push({ alId: a.alId, felder: aenderungen });
    neueBasis[a.alId] = stand(r, felder);
    neu.push(a);
  }

  for (const key of Object.keys(fern)) {
    const alId = Number(key), r = fern[key];
    if (gesehenIds.has(alId)) continue;
    const b = basis[alId], zeit = geloescht[alId], felder = felderFuer(r.anime, alleFelder);
    const dortGeaendert = b && felder.some(f => b[f] !== undefined && wert(r, f) !== b[f]);
    if (zeit && !(dortGeaendert && r.aktualisiert > zeit)) { entfernen.push({ alId, listId: r.listId }); neueBasis[alId] = stand(r, felder); continue; }
    neueBasis[alId] = stand(r, felder);
    neu.push({ ...r.anime, ...stand(r, felder), notiz: r.notiz || "", geaendert: r.aktualisiert });
  }
  return { liste: neu, basis: neueBasis, senden, entfernen, verschwunden };
}

// ---------- Netzwerk ----------
async function holeKonto(token) {
  return (await abfragen("query { Viewer { id name } }", {}, { token })).Viewer;
}

async function holeFerneListe(userId, token) {
  const fern = {};
  for (const art of ["ANIME", "MANGA"]) for (let chunk = 1; ; chunk++) {
    const d = await abfragen(`query ($u: Int, $c: Int, $art: MediaType) { MediaListCollection(userId: $u, type: $art, chunk: $c, perChunk: 500) {
      hasNextChunk lists { entries { id mediaId status progress progressVolumes score(format: POINT_10) notes updatedAt media { ${FELDER} } } } } }`, { u: userId, c: chunk, art }, { token });
    const c = d.MediaListCollection;
    if (!c || !Array.isArray(c.lists)) throw new ApiFehler("AniList hat keine Liste geschickt.", "server");
    for (const l of c.lists) for (const e of l.entries) {
      if (!e.media || fern[e.mediaId]) continue;
      fern[e.mediaId] = {
        listId: e.id, status: VON_ANILIST[e.status] || "geplant", gesehen: e.progress || 0, baende: e.progressVolumes || 0,
        bewertung: Math.round(e.score || 0), notiz: e.notes || "", aktualisiert: (e.updatedAt || 0) * 1000, anime: umwandeln(e.media),
      };
    }
    if (!c.hasNextChunk) break;
  }
  return fern;
}

// Baut eine Sammel-Anfrage, damit das Limit von AniList (30 Anfragen pro Minute) reicht
function baueAenderung(senden, entfernen) {
  const parameter = [], teile = [], werte = {};
  const typ = { status: ["status", "MediaListStatus"], gesehen: ["progress", "Int"], baende: ["progressVolumes", "Int"], bewertung: ["scoreRaw", "Int"], notiz: ["notes", "String"] };
  senden.forEach((s, i) => {
    parameter.push(`$m${i}: Int`); werte["m" + i] = s.alId;
    const args = [`mediaId: $m${i}`];
    for (const [f, w] of Object.entries(s.felder)) {
      const [name, art] = typ[f], v = f + i;
      parameter.push(`$${v}: ${art}`); args.push(`${name}: $${v}`);
      werte[v] = f === "status" ? NACH_ANILIST[w] : f === "bewertung" ? w * 10 : w;
    }
    teile.push(`s${i}: SaveMediaListEntry(${args.join(", ")}) { id status progress progressVolumes score(format: POINT_10) notes }`);
  });
  entfernen.forEach((e, i) => {
    parameter.push(`$x${i}: Int`); werte["x" + i] = e.listId;
    teile.push(`d${i}: DeleteMediaListEntry(id: $x${i}) { deleted }`);
  });
  return { query: `mutation (${parameter.join(", ")}) { ${teile.join("\n")} }`, werte };
}
if (typeof module !== "undefined") module.exports = { planeAbgleich, baueAenderung, notizMitBaenden, trenneNotiz };
