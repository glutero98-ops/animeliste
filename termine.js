// ===== Deutsche Manga-Termine =====
// Die Datei daten/termine.json wird täglich auf GitHub aus dem freien Katalog der Deutschen
// Nationalbibliothek erstellt (werkzeuge/termine.js). Hier wird sie nur gelesen und zugeordnet.

// Vergleichsform eines Titels: nur Kleinbuchstaben und Ziffern, ohne Akzente und Satzzeichen
const titelKey = t => (t || "").normalize("NFKD").replace(/[\u0300-\u036f\u0098\u009c]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/×/g, "x").replace(/&/g, "und").replace(/[^\p{L}\p{N}]/gu, "");

const SONDERAUSGABE = /massiv|gigantik|deluxe|perfect|ultimate|edition|ausgabe|\bin ?1\b|\d ?in ?\d|luxury|master/i;

// Sucht zu den Namen eines Manga die passende deutsche Reihe. Lieber keine als eine falsche.
function findeReihe(reihen, namen) {
  const keys = [...new Set(namen.map(titelKey).filter(k => k.length > 1))];
  for (const k of keys) if (Object.hasOwn(reihen, k)) return k;
  // Der Katalog schreibt japanische Partikel mal so, mal so (wa/ha, o/wo)
  const originale = new Set([...keys, ...namen.map(n => titelKey((n || "").replace(/\bwa\b/gi, "ha").replace(/\bwo\b/gi, "o"))), ...namen.map(n => titelKey((n || "").replace(/\bwa\b/gi, "ha")))]);
  // Einzelbände mit demselben Originaltitel sind meist Artbooks oder Begleitbücher
  const treffer = Object.keys(reihen).filter(k => !reihen[k].e && reihen[k].o?.some(o => originale.has(o)));
  const normal = treffer.filter(k => !SONDERAUSGABE.test(reihen[k].n));
  return normal.length === 1 ? normal[0] : null;
}

// Datum ist "2027", "2027-02" oder "2027-02-05". Liefert den letzten Moment, der noch dazugehört.
function terminEnde(d) {
  const [j, m, t] = d.split("-").map(Number);
  return new Date(t ? j : m ? j : j + 1, t ? m - 1 : m || 0, t ? t + 1 : 1).getTime() - 1;
}
function terminText(d) {
  const [j, m, t] = d.split("-").map(Number);
  if (!m) return `${j}, Monat noch offen`;
  return new Date(j, m - 1, t || 1).toLocaleDateString("de-DE", t ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { month: "long", year: "numeric" });
}

// Alle bekannten Termine eines Eintrags. Selbst eingetragene gehen vor.
function bandTermine(a) {
  const alle = new Map((a.de?.b || []).map(([band, datum, isbn, preis]) => [band, { band, datum, isbn, preis, verlag: a.de.v }]));
  if (a.termin) alle.set(a.termin.band, { ...alle.get(a.termin.band), ...a.termin, verlag: a.termin.verlag || a.de?.v || "", selbst: true });
  return [...alle.values()].sort((x, y) => terminEnde(x.datum) - terminEnde(y.datum) || x.band - y.band);
}
const kommendeBaende = (a, jetzt = Date.now()) => bandTermine(a).filter(t => terminEnde(t.datum) >= jetzt);

if (typeof module !== "undefined") module.exports = { titelKey, findeReihe, terminEnde, terminText, bandTermine, kommendeBaende };
