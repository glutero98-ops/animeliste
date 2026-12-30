// Erstellt daten/termine.json aus dem Katalog der Deutschen Nationalbibliothek (Metadaten: CC0 1.0).
// Schnittstelle: https://www.dnb.de/sru   Start: node werkzeuge/termine.js
const fs = require("node:fs"), path = require("node:path");
const { titelKey } = require("../termine.js");
const DATEI = path.join(__dirname, "../daten/termine.json");
const VERLAGE = /altraverse|carlsen manga|hayabusa|egmont manga|tokyopop|kaz[eé]|crunchyroll|(manga|manhwa) cult|dokico|loewe manga|papertoons|panini manga/i;
const PAKET = /schuber|paket|sammelbox|komplettbox|box-?set|\bim (set|bundle)\b|bundle|starter-?(set|pack)|kalender|adventskalender|notizbuch/i;
const SONDER = /limited|limitiert|collector|variant|special edition|sonderausgabe|exklusiv/i;

const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const klartext = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (g, e) => e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : entities[e] ?? g)
  .replace(/[\u0098\u009c]/g, "").normalize("NFC").replace(/\s+/g, " ").trim();

function leseSaetze(xml) {
  return [...xml.matchAll(/<record\b[^>]*type="Bibliographic"[^>]*>([\s\S]*?)<\/record>/g)].map(([, s]) => ({
    leader: s.match(/<leader>([^<]*)/)?.[1] || "",
    felder: [...s.matchAll(/<datafield\b[^>]*tag="(\d{3})"[^>]*>([\s\S]*?)<\/datafield>/g)].map(([, tag, f]) => ({
      tag, teile: [...f.matchAll(/<subfield code="(.)">([^<]*)/g)].map(([, c, w]) => [c, klartext(w)]),
    })),
  }));
}

// "One Piece 114" → { name: "One Piece", nr: 114 }
function zerlege(titel) {
  const m = titel.match(/^(.+?)(?:\s*[,:–-])?\s+(?:Band|Bd\.?|Vol\.?)\s*0*(\d{1,3})\b(?:\s*[:,(–-]?\s*(.+))?$/i)
    || titel.match(/^(.+?)(?<!\bNo\.?|\bNr\.?)(?:\s*[,:–-])?\s+0*(\d{1,3})(?:\s*[:,(–-]\s*(.+))?$/);
  return m && Number(m[2]) > 0 ? { name: m[1].replace(/\s*(?:[,:–-]|\bBand)$/i, "").trim(), nr: Number(m[2]), zusatz: m[3] || "" } : { name: titel, nr: null, zusatz: "" };
}

function werteAus(satz) {
  const alle = (tag, code) => satz.felder.filter(f => f.tag === tag).flatMap(f => f.teile.filter(t => t[0] === code).map(t => t[1]));
  const titel = alle("245", "a")[0];
  // Nur einzelne Bände, keine Zeitschriften und keine Sammeleinträge für ganze Reihen
  if (!titel || satz.leader[7] !== "m" || satz.leader[19] === "a") return null;
  const schlagworte = alle("653", "a"), serien = satz.felder.filter(f => f.tag === "490").map(f => Object.fromEntries(f.teile.slice().reverse()));
  const verlage = alle("264", "b"), verlag = (verlage.find(v => VERLAGE.test(v)) || verlage[0] || "").replace(/\s*(GmbH|Verlags?\b|Entertainment|& Co\.? KG).*$/i, "").replace(/[-!\s]+$/, "").replace(/^altraverse$/i, "altraverse").trim();
  if (!schlagworte.some(s => /VLB-WN.*Manga/i.test(s)) && !verlage.some(v => VERLAGE.test(v))) return null;
  if (alle("338", "b").includes("cr") || schlagworte.some(s => /Produktform.*(electronic|e-?book|epub|digital)/i.test(s))) return null;
  const ganz = [titel, ...alle("245", "b"), ...alle("245", "n"), ...alle("245", "p"), ...serien.map(s => s.a || "")].join(" ");
  if (/light novel|\bnovels?\b|roman\b/i.test(ganz) || PAKET.test(ganz)) return null;

  let { name, nr, zusatz } = zerlege(titel);
  const n = alle("245", "n")[0]?.match(/\d{1,3}/)?.[0];
  if (n) { name = titel; nr = Number(n); }
  const serie = serien.find(s => s.a && /^\D*\d{1,3}$/.test(s.v || ""));
  if (nr === null && serie && titelKey(serie.a) === titelKey(titel)) { name = serie.a; nr = Number(serie.v.match(/\d+/)[0]); }
  // Neuausgaben mit eigener Zählung als eigene Reihe führen
  const ausgabe = [...alle("245", "b"), ...alle("250", "a"), zusatz].join(" ").match(/\b(master|perfect|ultimate|deluxe|luxury|massiv|new)[ -]edition\b|\b\d ?in ?1\b/i)?.[0];
  if (ausgabe && !titelKey(name).includes(titelKey(ausgabe))) name += " – " + ausgabe;
  const original = alle("240", "a").map(t => titelKey(zerlege(t).name)).filter(Boolean);
  const monat = alle("263", "a")[0]?.match(/^(\d{4})(\d{2})/), jahr = alle("264", "c").join(" ").match(/\d{4}/)?.[0];
  const preis = alle("020", "c").join(" ").match(/EUR (\d+(?:\.\d+)?)/)?.[1];
  const stand = alle("925", "a");
  name = name.replace(/^\((.+)\)$/, "$1");
  return {
    name, nr: nr ?? 1, einzel: nr === null, original, verlag, sonder: SONDER.test(zusatz + " " + ganz),
    datum: monat && +monat[2] >= 1 && +monat[2] <= 12 ? `${monat[1]}-${monat[2]}` : jahr || "",
    // "ra" heißt: liegt der Bibliothek vor. Ist der Monat schon gelöscht, ist der Band ebenfalls erschienen.
    angekuendigt: satz.leader[17] === "8" && !stand.includes("ra") && (!!monat || Number(jahr) > new Date().getFullYear()), isbn: alle("020", "a").find(i => /^97[89]\d{10}$/.test(i)) || "", preis: preis ? Number(preis) : 0,
  };
}

// Fügt die Bände zu Reihen zusammen. alt: Reihen aus der bisherigen Datei
function baueReihen(baende, alt, heute) {
  const monat = heute.slice(0, 7), jahr = heute.slice(0, 4);
  const grenze = new Date(Date.UTC(+jahr, +heute.slice(5, 7) - 7, 1)).toISOString().slice(0, 7);
  const reihen = {};
  for (const b of baende) {
    const key = titelKey(b.name);
    if (!key) continue;
    const r = reihen[key] ??= { n: b.name, o: new Set(), v: {}, b: new Map(), m: 0 };
    const grossbuchstaben = t => (t === t.toUpperCase() ? 0 : t.replace(/\P{Lu}/gu, "").length);
    if (grossbuchstaben(b.name) > grossbuchstaben(r.n)) r.n = b.name;
    b.original.forEach(o => o !== key && r.o.add(o));
    r.v[b.verlag] = (r.v[b.verlag] || 0) + 1;
    const da = b.datum ? (b.datum.length === 4 ? b.datum < jahr || !b.angekuendigt : b.datum <= monat || !b.angekuendigt) : !b.angekuendigt;
    if (da) r.m = Math.max(r.m, b.nr);
    const vorher = r.b.get(b.nr);
    // Normale Ausgabe geht vor Sonderausgabe, sonst die früher erschienene
    if (!vorher || (vorher.sonder && !b.sonder) || (vorher.sonder === b.sonder && b.datum && (!vorher.datum || b.datum < vorher.datum))) r.b.set(b.nr, { ...b, da });
  }
  const fertig = {};
  // Alles vor dem nächsten angekündigten Band ist schon erschienen
  for (const r of Object.values(reihen)) {
    const offen = [...r.b.values()].filter(x => !x.da).map(x => x.nr);
    if (offen.length) r.m = Math.max(r.m, Math.min(...offen) - 1);
  }
  for (const [key, r] of Object.entries(reihen)) {
    const vorher = alt[key], alteTermine = new Map((vorher?.b || []).map(x => [x[0], x[1]]));
    const b = [...r.b.values()].map(x => {
      // Nach dem Erscheinen verschwindet der Monat oft aus dem Katalog: den bekannten behalten
      const bekannt = alteTermine.get(x.nr);
      const datum = x.datum.length === 4 && x.da ? (bekannt?.length > 4 && bekannt <= monat ? bekannt : "") : x.datum;
      return [x.nr, datum, x.isbn, x.preis];
    }).filter(x => x[1] && x[1] >= (x[1].length === 4 ? jahr : grenze)).sort((x, y) => x[0] - y[0]);
    fertig[key] = { n: r.n, v: Object.entries(r.v).sort((x, y) => y[1] - x[1])[0][0], m: Math.max(r.m, vorher?.m || 0), b };
    if ([...r.b.values()].every(x => x.einzel)) fertig[key].e = 1; // Einzelband ohne Nummer
    if (r.o.size) fertig[key].o = [...r.o].sort();
  }
  for (const [key, r] of Object.entries(alt)) if (!fertig[key]) fertig[key] = { ...r, b: [] };
  return Object.fromEntries(Object.entries(fertig).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const warte = ms => new Promise(r => setTimeout(r, ms));
async function hole(abfrage, ab) {
  const url = "https://services.dnb.de/sru/dnb?" + new URLSearchParams({ version: "1.1", operation: "searchRetrieve", query: abfrage, recordSchema: "MARC21-xml", maximumRecords: "100", startRecord: String(ab) });
  for (let versuch = 0; ; versuch++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error("Fehler " + r.status);
      const xml = await r.text(), anzahl = xml.match(/numberOfRecords>(\d+)</)?.[1];
      if (anzahl === undefined) throw new Error("Unerwartete Antwort: " + xml.slice(0, 300));
      return { anzahl: Number(anzahl), saetze: leseSaetze(xml) };
    } catch (f) { if (versuch >= 3) throw f; await warte(5000 * (versuch + 1)); }
  }
}

async function start() {
  const heute = new Date().toISOString().slice(0, 10), jahr = Number(heute.slice(0, 4));
  let alt = { reihen: {} };
  try { alt = JSON.parse(fs.readFileSync(DATEI, "utf8")); } catch { /* erster Lauf */ }
  const baende = [];
  // Beim ersten Mal weiter zurück, danach nur so weit, wie sich noch etwas ändert
  const von = !Object.keys(alt.reihen).length ? jahr - 2 : Number(heute.slice(5, 7)) <= 7 ? jahr - 1 : jahr;
  for (let j = von; j <= jahr + 1; j++) {
    let gelesen = 0;
    for (let ab = 1, anzahl = 1; ab <= anzahl; ab += 100) {
      const d = await hole(`sgt=741.5 and jhr=${j} not mat=online`, ab);
      anzahl = d.anzahl; gelesen += d.saetze.length;
      baende.push(...d.saetze.map(werteAus).filter(Boolean));
      await warte(500);
    }
    console.log(j, gelesen, "Einträge gelesen,", baende.length, "Manga-Bände bisher");
  }
  const reihen = baueReihen(baende, alt.reihen, heute);
  if (baende.length < 500) throw new Error("Verdächtig wenige Bände, die alte Datei bleibt.");
  if (JSON.stringify(reihen) === JSON.stringify(alt.reihen)) { console.log("Nichts Neues."); return; }
  fs.mkdirSync(path.dirname(DATEI), { recursive: true });
  const zeilen = Object.entries(reihen).map(([k, r]) => JSON.stringify(k) + ":" + JSON.stringify(r));
  fs.writeFileSync(DATEI, `{"stand":"${heute}","quelle":"Deutsche Nationalbibliothek, CC0 1.0","reihen":{\n${zeilen.join(",\n")}\n}}\n`);
  console.log(zeilen.length, "Reihen gespeichert.");
}
if (require.main === module) start().catch(f => { console.error(f); process.exit(1); });
module.exports = { leseSaetze, zerlege, werteAus, baueReihen };
