// Läuft bei GitHub (siehe .github/workflows/neuigkeiten.yml), nicht in der App.
// Holt nur Überschrift, Link und Datum deutscher Meldungen und schreibt sie in eine Datei.
const fs = require("node:fs");

const TAGE = 90, HOECHSTENS = 1500;
const QUELLEN = [
  { name: "Anime2You", art: "anime", url: "https://www.anime2you.de/feed/", basis: "https://www.anime2you.de/", lies: liesFeed },
  { name: "Manga Passion", art: "manga", url: "https://www.manga-passion.de/news/german", basis: "https://www.manga-passion.de/", lies: liesMangaPassion },
  { name: "Manga Passion", art: "international", url: "https://www.manga-passion.de/news/international", basis: "https://www.manga-passion.de/", lies: liesMangaPassion },
];

const ZEICHEN = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", raquo: "»", laquo: "«", bdquo: "„", ldquo: "“", rdquo: "”", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß" };
const zeichen = n => { try { return String.fromCodePoint(n); } catch { return ""; } };
const text = s => (s || "").replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").replace(/<[^>]*>/g, "")
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (ganz, hex, dez, name) => hex ? zeichen(parseInt(hex, 16)) : dez ? zeichen(Number(dez)) : ZEICHEN[name] ?? ganz)
  .replace(/\s+/g, " ").trim();
const teil = (s, muster) => s.match(muster)?.[1] ?? "";

function liesFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, i]) => ({
    titel: text(teil(i, /<title>([\s\S]*?)<\/title>/)), link: text(teil(i, /<link>([\s\S]*?)<\/link>/)),
    zeit: Date.parse(teil(i, /<pubDate>([\s\S]*?)<\/pubDate>/)), rubrik: text(teil(i, /<category>([\s\S]*?)<\/category>/)),
  }));
}
function liesMangaPassion(html) {
  return [...html.matchAll(/<article\b([\s\S]*?)<\/article>/g)].map(([, a]) => {
    const kopf = teil(a, /<h3\b[^>]*itemProp="headline"[^>]*>([\s\S]*?)<\/h3>/i);
    return { titel: text(kopf), link: text(teil(kopf, /href="([^"]*)"/)), zeit: Date.parse(teil(a, /<time\b[^>]*dateTime="([^"]*)"/i)), rubrik: "" };
  });
}

// Nur vollständige Meldungen, deren Link wirklich zur Quelle führt
function pruefe(meldungen, quelle, jetzt = Date.now()) {
  return meldungen.flatMap(m => {
    let link;
    try { link = new URL(m.link, quelle.basis); } catch { return []; }
    if (!m.titel || !m.link || !Number.isFinite(m.zeit) || link.protocol !== "https:" || link.origin !== new URL(quelle.basis).origin) return [];
    return [{ titel: m.titel.slice(0, 300), link: link.href, zeit: Math.min(m.zeit, jetzt), quelle: quelle.name, art: quelle.art, ...(m.rubrik ? { rubrik: m.rubrik.slice(0, 60) } : {}) }];
  });
}
function zusammenfuehren(alt, neu, jetzt = Date.now()) {
  const alle = new Map();
  for (const m of [...alt, ...neu]) alle.set(m.link, m);
  return [...alle.values()].filter(m => m.zeit > jetzt - TAGE * 86400000).sort((x, y) => y.zeit - x.zeit || (x.link < y.link ? -1 : 1)).slice(0, HOECHSTENS);
}

async function los(datei) {
  let alt = { meldungen: [], quellen: {} };
  if (fs.existsSync(datei)) alt = JSON.parse(fs.readFileSync(datei, "utf8"));
  const neu = [], quellen = { ...alt.quellen };
  let fehler = 0;
  for (const q of QUELLEN) {
    try {
      const r = await fetch(q.url, { headers: { "User-Agent": "Animeliste-Neuigkeiten/1.0" }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error("Status " + r.status);
      const gefunden = pruefe(q.lies(await r.text()), q);
      if (!gefunden.length) throw new Error("keine Meldungen erkannt");
      neu.push(...gefunden);
      quellen[q.name + "/" + q.art] = Date.now();
      console.log(`${q.name} (${q.art}): ${gefunden.length} Meldungen`);
    } catch (f) { fehler++; console.log(`::warning::${q.name} (${q.art}): ${f.message}`); }
  }
  if (fehler === QUELLEN.length) throw new Error("Keine Quelle war erreichbar.");
  const meldungen = zusammenfuehren(alt.meldungen, neu);
  fs.writeFileSync(datei, JSON.stringify({ version: 1, stand: Date.now(), quellen, meldungen }, null, 1) + "\n");
  console.log(meldungen.length + " Meldungen gespeichert");
}

if (require.main === module) los(process.argv[2]).catch(f => { console.error(f.message); process.exit(1); });
module.exports = { liesFeed, liesMangaPassion, pruefe, zusammenfuehren };
