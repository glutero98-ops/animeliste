const test = require("node:test"), assert = require("node:assert");
const { namenVon, passt, teileVon, neueTeile } = require("../neuigkeiten.js");
const m = (romaji, english, synonyms = []) => ({ title: { romaji, english }, synonyms });

test("Titel in Meldungen erkennen", () => {
  const op = namenVon([m("ONE PIECE", "ONE PIECE", ["ワンピース", "OP"])]);
  assert(passt("Carlsen Manga! kündigt Heroes-Edition zu „One Piece“ an", op));
  assert(passt("Japan verwandelt Schnellzugwagen in »One Piece«-Erlebniswelt", op));
  const ds = namenVon([m("Kimetsu no Yaiba", "Demon Slayer: Kimetsu no Yaiba")]);
  assert(passt("Sony löscht KI-Finale von »Demon Slayer« nach über 17 Millionen Aufrufen", ds));
  assert(!passt("Sieben neue Plüschanhänger zu »Jujutsu Kaisen« vorgestellt", ds));
});
test("Deutscher Titel aus den Synonymen", () => {
  assert(passt("22 Manga-Künstler zeichnen Charaktere aus »Die Tagebücher der Apothekerin«", namenVon([m("Kusuriya no Hitorigoto", "The Apothecary Diaries", ["Die Tagebücher der Apothekerin"])])));
});
test("Einwortige Titel nur als genannter Titel", () => {
  const monster = namenVon([m("MONSTER", "Monster")]);
  assert(passt("Neuauflage von „Monster“ angekündigt", monster));
  assert(!passt("Monster-Anime startet im Januar", monster));
  assert(!passt("„Monster Musume“ bekommt neuen Band", monster));
  const bleach = namenVon([m("BLEACH", "Bleach")]);
  assert(passt("»Bleach: Thousand-Year Blood War« geht weiter", bleach));
  assert(passt("»Bleach Staffel 2« angekündigt", bleach));
});
test("Staffelangaben und Zahlen", () => {
  assert(passt("Vierte Staffel zu „Spy x Family“ angekündigt", namenVon([m("SPY×FAMILY Season 2", "SPY x FAMILY Season 2")])));
  assert(!namenVon([m("86", "86")]).length);
});
test("Neu angekündigte Teile", () => {
  const jetzt = Date.parse("2026-12-30T12:00:00Z");
  const teile = [{ id: 1, status: "NOT_YET_RELEASED" }, { id: 3, status: "NOT_YET_RELEASED" }, { id: 4, status: "FINISHED" },
    { id: 5, status: "RELEASING", startDate: { year: 2026, month: 12 } }, { id: 6, status: "RELEASING", startDate: { year: 1999, month: 10 } }];
  assert.deepEqual(neueTeile([1, 2], teile, jetzt).map(m => m.id), [3, 5]);
});
test("Franchise über Anime, Manga und Fortsetzungen, ohne Crossover", () => {
  const t = (id, ...kanten) => [id, { id, relations: { edges: kanten.map(([relationType, nid]) => ({ relationType, node: { id: nid } })) } }];
  const netz = new Map([t(1, ["SEQUEL", 2], ["ADAPTATION", 3], ["CHARACTER", 9]), t(2, ["PREQUEL", 1]), t(3, ["SPIN_OFF", 4], ["ADAPTATION", 1]), t(4), t(9)]);
  assert.deepEqual(teileVon(2, netz).map(m => m.id), [2, 1, 3, 4]);
});
