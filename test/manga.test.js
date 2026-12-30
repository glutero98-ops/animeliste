const test = require("node:test"), assert = require("node:assert");
const { planeAbgleich, baueAenderung, notizMitBaenden, trenneNotiz } = require("../abgleich.js");
const { titelKey, findeReihe, terminEnde, kommendeBaende } = require("../termine.js");
const { leseSaetze, zerlege, werteAus, baueReihen } = require("../werkzeuge/termine.js");
const F = ["status", "gesehen", "bewertung", "baende"];

test("Gelesene Bände werden nur bei Manga gesendet", () => {
  const e = { status: "schaue", gesehen: 1, bewertung: 0, notiz: "" };
  const p = planeAbgleich({ liste: [{ id: 1, alId: 1, ...e }, { id: "m2", alId: 2, art: "manga", baende: 4, ...e }], fern: {}, basis: {}, geloescht: {}, felder: F });
  assert.ok(!("baende" in p.senden[0].felder)); assert.equal(p.senden[1].felder.baende, 4);
  const { query, werte } = baueAenderung([p.senden[1]], []);
  assert.match(query, /progressVolumes: \$baende0/); assert.equal(werte.baende0, 4);
});
test("Alter Abgleich-Stand ohne Bände löst bei Anime nichts aus", () => {
  const e = { status: "schaue", gesehen: 5, bewertung: 8 };
  const p = planeAbgleich({ liste: [{ id: 1, alId: 1, geaendert: 1, ...e }], fern: { 1: { ...e, baende: 0, notiz: "", aktualisiert: 9, anime: { id: 1, alId: 1 } } }, basis: { 1: e }, geloescht: {}, felder: F });
  assert.equal(p.senden.length, 0); assert.equal(p.liste.length, 1); assert.equal(p.liste[0].bewertung, 8);
});
test("Manga vom anderen Gerät kommt mit Bänden an", () => {
  const p = planeAbgleich({ liste: [], fern: { 2: { status: "schaue", gesehen: 0, bewertung: 0, baende: 7, notiz: "", aktualisiert: 9, anime: { id: "m2", alId: 2, art: "manga" } } }, basis: {}, geloescht: {}, felder: F });
  assert.equal(p.liste[0].baende, 7); assert.equal(p.basis[2].baende, 7);
});
test("Gekaufte Bände in der Notiz", () => {
  const a = { notiz: "Regal\noben", gekauft: [1, 2, 3, 7] };
  assert.equal(notizMitBaenden(a), "Regal\noben\nGekaufte Bände: 1-3, 7");
  assert.deepEqual(trenneNotiz(notizMitBaenden(a)), a);
  assert.deepEqual(trenneNotiz(notizMitBaenden({ notiz: "", gekauft: [5] })), { notiz: "", gekauft: [5] });
  assert.deepEqual(trenneNotiz("nur Text"), { notiz: "nur Text", gekauft: [] });
});
test("Titel zerlegen", () => {
  const z = t => { const { name, nr } = zerlege(t); return [name, nr]; };
  assert.deepEqual(z("One Piece 114"), ["One Piece", 114]);
  assert.deepEqual(z("5 Seconds to Death 25"), ["5 Seconds to Death", 25]);
  assert.deepEqual(z("99% Sukkubus-chan 04"), ["99% Sukkubus-chan", 4]);
  assert.deepEqual(z("16647: Game and Reality, Band 1"), ["16647: Game and Reality", 1]);
  assert.deepEqual(z("Zom 100 – Band 3"), ["Zom 100", 3]);
  assert.deepEqual(z("Kaiju No.8 5"), ["Kaiju No.8", 5]);
  assert.deepEqual(z("Kaiju No. 8 – Band 16 (Finale)"), ["Kaiju No. 8", 16]);
  assert.deepEqual(z("Kaiju No. 8 – Band 15 mit Dekorama"), ["Kaiju No. 8", 15]);
  assert.deepEqual(z("Kaiju No. 8"), ["Kaiju No. 8", null]);
  assert.deepEqual(z("Akira"), ["Akira", null]);
});
test("Reihe finden", () => {
  const r = { frierennachdemendederreise: { n: "Frieren" }, narutomassiv: { n: "Naruto Massiv", o: ["naruto"] }, "5secondstodeath": { n: "5 Seconds to Death", o: ["deatte5byoudebattle"] } };
  assert.equal(findeReihe(r, ["Sousou no Frieren", "Frieren – Nach dem Ende der Reise"]), "frierennachdemendederreise");
  assert.equal(findeReihe(r, ["Naruto"]), null);
  assert.equal(findeReihe(r, ["Deatte 5-byou de Battle"]), "5secondstodeath");
  assert.equal(titelKey("Café & Löwe"), "cafeundlowe");
});
test("Monatstermin gilt bis Monatsende", () => {
  assert.equal(new Date(terminEnde("2027-02") + 1).getMonth(), 2);
  const a = { de: { v: "Carlsen Manga", b: [[113, "2026-10"], [114, "2027-02"]] }, termin: { band: 114, datum: "2027-02-05", verlag: "" } };
  assert.deepEqual(kommendeBaende(a, new Date(2026, 11, 30).getTime()).map(t => [t.band, t.datum, t.verlag]), [[114, "2027-02-05", "Carlsen Manga"]]);
  assert.equal(kommendeBaende(a, new Date(2027, 1, 6).getTime()).length, 0);
});
const satz = (leader, felder) => `<record xmlns="http://www.loc.gov/MARC21/slim" type="Bibliographic"><leader>${leader}</leader>${felder.map(([t, ...s]) => `<datafield tag="${t}" ind1=" " ind2=" ">${s.map(([c, w]) => `<subfield code="${c}">${w}</subfield>`).join("")}</datafield>`).join("")}</record>`;
const manga = (titel, monat, x = []) => satz("00000nam a22000008c 4500", [["020", ["a", "9783551805232"], ["c", ": EUR 7.50 (DE), EUR 7.80 (AT)"]], ["245", ["a", titel]], ["264", ["a", "Hamburg"], ["b", "Carlsen Manga"], ["c", "2027"]], ["263", ["a", monat]], ["653", ["a", "(VLB-WN)2182: Taschenbuch / Comic/Manga, Manhwa"]], ...x]);
test("Katalogeinträge auswerten", () => {
  const b = leseSaetze([manga("One Piece 114", "202702", [["490", ["a", "One Piece"], ["v", "114"]]]), manga("Frieren: Pr&#228;ludium 02", "202612", [["490", ["a", "Frieren. Light Novel"], ["v", "2"]]]), manga("One Piece 1-3 im Schuber", "202702")].join("")).map(werteAus);
  assert.equal(werteAus(leseSaetze(manga("AJIN 01", "202707").replace("AJIN 01</subfield>", 'AJIN 01</subfield><subfield code="b">Master Edition</subfield>'))[0]).name, "AJIN – Master Edition");
  assert.equal(b[1], null); assert.equal(b[2], null);
  assert.deepEqual([b[0].name, b[0].nr, b[0].datum, b[0].verlag, b[0].preis, b[0].isbn], ["One Piece", 114, "2027-02", "Carlsen Manga", 7.5, "9783551805232"]);
  const alt = { onepiece: { n: "One Piece", v: "Carlsen Manga", m: 113, b: [[113, "2026-10", "", 0]] }, naruto: { n: "Naruto", v: "Carlsen Manga", m: 72, b: [] } };
  const r = baueReihen([b[0], { ...b[0], nr: 113, datum: "2026", angekuendigt: false }], alt, "2026-12-30");
  assert.equal(r.onepiece.m, 113); assert.deepEqual(r.onepiece.b.map(x => x.slice(0, 2)), [[113, "2026-10"], [114, "2027-02"]]); assert.equal(r.naruto.m, 72);
});
