// ===== Abgleich zwischen Geräten über AniList =====
// Jedes Gerät merkt sich den Stand vom letzten Abgleich ("basis"). Daran erkennt es,
// was hier und was auf dem anderen Gerät geändert wurde, und führt beides zusammen.

const NACH_ANILIST = { schaue: "CURRENT", geplant: "PLANNING", fertig: "COMPLETED", pausiert: "PAUSED", abgebrochen: "DROPPED" };
const VON_ANILIST = { CURRENT: "schaue", REPEATING: "schaue", PLANNING: "geplant", COMPLETED: "fertig", PAUSED: "pausiert", DROPPED: "abgebrochen" };

const leerWert = f => (f === "notiz" ? "" : 0);
const wert = (e, f) => e[f] ?? leerWert(f);

// Reine Rechenfunktion ohne Netz, damit sie sich gut testen lässt.
// liste: eigene Einträge, fern: {alId: Eintrag bei AniList}, basis: {alId: Stand vom letzten Mal},
// geloescht: {alId: Zeitpunkt}, felder: welche Felder abgeglichen werden
function planeAbgleich({ liste, fern, basis, geloescht, felder }) {
  const neu = [], senden = [], entfernen = [], neueBasis = {}, verschwunden = [];
  const gesehenIds = new Set();
  const stand = e => Object.fromEntries(felder.map(f => [f, wert(e, f)]));

  for (const alt of liste) {
    if (!alt.alId || gesehenIds.has(alt.alId)) { neu.push(alt); continue; }
    gesehenIds.add(alt.alId);
    const a = { ...alt }, r = fern[a.alId], b = basis[a.alId];

    if (!r) {
      const geaendert = b && felder.some(f => b[f] !== undefined && wert(a, f) !== b[f]);
      if (b && !geaendert) { verschwunden.push(a); continue; } // auf dem anderen Gerät gelöscht
      neu.push(a);
      senden.push({ alId: a.alId, felder: stand(a) });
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
    neueBasis[a.alId] = stand(r);
    neu.push(a);
  }

  for (const key of Object.keys(fern)) {
    const alId = Number(key), r = fern[key];
    if (gesehenIds.has(alId)) continue;
    const b = basis[alId], zeit = geloescht[alId];
    const dortGeaendert = b && felder.some(f => b[f] !== undefined && wert(r, f) !== b[f]);
    if (zeit && !(dortGeaendert && r.aktualisiert > zeit)) { entfernen.push({ alId, listId: r.listId }); neueBasis[alId] = stand(r); continue; }
    neueBasis[alId] = stand(r);
    neu.push({ ...r.anime, ...stand(r), notiz: r.notiz || "", geaendert: r.aktualisiert });
  }
  return { liste: neu, basis: neueBasis, senden, entfernen, verschwunden };
}

// ---------- Netzwerk ----------
async function holeKonto(token) {
  return (await abfragen("query { Viewer { id name } }", {}, { token })).Viewer;
}

async function holeFerneListe(userId, token) {
  const fern = {};
  for (let chunk = 1; ; chunk++) {
    const d = await abfragen(`query ($u: Int, $c: Int) { MediaListCollection(userId: $u, type: ANIME, chunk: $c, perChunk: 500) {
      hasNextChunk lists { entries { id mediaId status progress score(format: POINT_10) notes updatedAt media { ${FELDER} } } } } }`, { u: userId, c: chunk }, { token });
    const c = d.MediaListCollection;
    if (!c || !Array.isArray(c.lists)) throw new ApiFehler("AniList hat keine Liste geschickt.", "server");
    for (const l of c.lists) for (const e of l.entries) {
      if (!e.media || fern[e.mediaId]) continue;
      fern[e.mediaId] = {
        listId: e.id, status: VON_ANILIST[e.status] || "geplant", gesehen: e.progress || 0,
        bewertung: Math.round(e.score || 0), notiz: e.notes || "", aktualisiert: (e.updatedAt || 0) * 1000, anime: umwandeln(e.media),
      };
    }
    if (!c.hasNextChunk) return fern;
  }
}

// Baut eine Sammel-Anfrage, damit das Limit von AniList (30 Anfragen pro Minute) reicht
function baueAenderung(senden, entfernen) {
  const parameter = [], teile = [], werte = {};
  const typ = { status: ["status", "MediaListStatus"], gesehen: ["progress", "Int"], bewertung: ["scoreRaw", "Int"], notiz: ["notes", "String"] };
  senden.forEach((s, i) => {
    parameter.push(`$m${i}: Int`); werte["m" + i] = s.alId;
    const args = [`mediaId: $m${i}`];
    for (const [f, w] of Object.entries(s.felder)) {
      const [name, art] = typ[f], v = f + i;
      parameter.push(`$${v}: ${art}`); args.push(`${name}: $${v}`);
      werte[v] = f === "status" ? NACH_ANILIST[w] : f === "bewertung" ? w * 10 : w;
    }
    teile.push(`s${i}: SaveMediaListEntry(${args.join(", ")}) { id status progress score(format: POINT_10) notes }`);
  });
  entfernen.forEach((e, i) => {
    parameter.push(`$x${i}: Int`); werte["x" + i] = e.listId;
    teile.push(`d${i}: DeleteMediaListEntry(id: $x${i}) { deleted }`);
  });
  return { query: `mutation (${parameter.join(", ")}) { ${teile.join("\n")} }`, werte };
}
if (typeof module !== "undefined") module.exports = { planeAbgleich, baueAenderung };
