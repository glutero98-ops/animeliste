// ===== Neuigkeiten: Franchise erkennen und Meldungen zuordnen =====
// Reine Rechenfunktionen ohne Netz und Oberfläche, damit sie sich testen lassen.

// CHARACTER, OTHER und COMPILATION verbinden oft fremde Reihen (Crossover, Sammelbände), deshalb zählen sie nicht zum Franchise.
const FRANCHISE_BEZIEHUNG = ["ADAPTATION", "SOURCE", "PREQUEL", "SEQUEL", "PARENT", "SIDE_STORY", "SPIN_OFF", "ALTERNATIVE", "SUMMARY"];
const ALLGEMEIN = new Set(["the movie", "movie", "gekijouban", "gekijoban", "special", "der film", "film", "ova", "season", "staffel"]);

const vereinfachen = t => (t || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/×/g, " x ").replace(/ß/g, "ss").replace(/['’`´]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const ohneStaffel = t => t.replace(/\s*[-–:,]?\s*(\(?(season|staffel|part|teil|cour)\s*\d+\)?|\d+(st|nd|rd|th)\s+season|(the\s+)?final season|\d+\.\s*staffel)\b.*$/i, "").trim();

// Alle Schreibweisen, unter denen eine Reihe in deutschen Meldungen vorkommen kann
function namenVon(medien) {
  const namen = new Set();
  const dazu = t => {
    const n = vereinfachen(t);
    if (n.length >= 3 && !/^\d+$/.test(n) && !ALLGEMEIN.has(n)) namen.add(n);
  };
  for (const m of medien) for (const t of [m.title?.romaji, m.title?.english, ...(m.synonyms || [])]) {
    // Titel in anderen Schriften würden zu Resten wie "op 2" zusammenfallen
    if (!t || /[^\u0000-\u024f\u1e00-\u1eff\u2000-\u206f\u2150-\u218f\u2600-\u27bf×]/.test(t)) continue;
    const kurz = ohneStaffel(t);
    dazu(t); dazu(kurz);
    const haupt = kurz.split(/:\s|\s[-–~]|\s\(/)[0];
    if (haupt !== kurz && vereinfachen(haupt).length >= 5) dazu(haupt);
  }
  return [...namen];
}

const zitate = t => [...t.matchAll(/[»„“"«‚]([^«»„“”"‘]{2,}?)[«“”"»‘]/g)].map(m => m[1]);
const enthaelt = (text, name) => (" " + text + " ").includes(" " + name + " ");

// Kurze oder einwortige Namen ("Monster", "Bleach") zählen nur als genannter Titel,
// längere auch mitten in der Überschrift.
function passt(ueberschrift, namen) {
  const ganz = vereinfachen(ueberschrift), titel = zitate(ueberschrift);
  return namen.some(name => {
    if (name.includes(" ") && name.length >= 7) return enthaelt(ganz, name);
    return titel.some(t => {
      const v = vereinfachen(t);
      if (v === name) return true;
      if (!v.startsWith(name + " ")) return false;
      const rest = v.slice(name.length + 1);
      return /^(\d+|staffel|season|film|movie|band|the movie|der film)\b/.test(rest) || new RegExp("^[^:–]{0," + (name.length + 3) + "}(:|\\s[-–])").test(t);
    });
  });
}

// Alle Teile eines Franchise, ausgehend von einem Titel. netz: Map(id → Titel mit relations)
function teileVon(start, netz, hoechstens = 150) {
  const ids = [start];
  for (let i = 0; i < ids.length && ids.length < hoechstens; i++) {
    for (const e of netz.get(ids[i])?.relations?.edges || []) {
      if (e.node && FRANCHISE_BEZIEHUNG.includes(e.relationType) && netz.has(e.node.id) && !ids.includes(e.node.id) && ids.length < hoechstens) ids.push(e.node.id);
    }
  }
  return ids.map(id => netz.get(id)).filter(Boolean);
}

// Was seit dem letzten Blick angekündigt wurde. Bei AniList werden auch alte Titel nachträglich
// verknüpft, deshalb zählt nur, was noch nicht erschienen ist oder gerade erst startet.
function neueTeile(bekannt, medien, jetzt = Date.now()) {
  const da = new Set(bekannt);
  return medien.filter(m => !da.has(m.id) && (m.status === "NOT_YET_RELEASED" ||
    (m.status === "RELEASING" && m.startDate?.year && new Date(m.startDate.year, (m.startDate.month || 1) - 1, 1) > jetzt - 60 * 86400000)));
}

if (typeof module !== "undefined") module.exports = { namenVon, passt, teileVon, neueTeile, vereinfachen, ohneStaffel };
