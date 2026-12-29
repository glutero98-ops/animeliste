// Start: node --test test/*.test.js
const test = require("node:test"), assert = require("node:assert");
const { planeAbgleich, baueAenderung } = require("../abgleich.js");
const F = ["status", "gesehen", "bewertung"];
const l = (x = {}) => ({ id: 1, alId: 1, titel: "A", status: "schaue", gesehen: 5, bewertung: 0, geaendert: 100, ...x });
const r = (x = {}) => ({ listId: 9, status: "schaue", gesehen: 5, bewertung: 0, notiz: "", aktualisiert: 50, anime: { id: 1, alId: 1, titel: "A" }, ...x });
const b = (x = {}) => ({ status: "schaue", gesehen: 5, bewertung: 0, ...x });
const plan = (liste, fern, basis = {}, geloescht = {}, felder = F) => planeAbgleich({ liste, fern, basis, geloescht, felder });

test("nur hier: hochladen", () => { const p = plan([l()], {}); assert.deepEqual(p.senden, [{ alId: 1, felder: b() }]); assert.equal(p.liste.length, 1); });
test("nur dort: übernehmen", () => { const p = plan([], { 1: r() }); assert.equal(p.liste[0].gesehen, 5); assert.equal(p.senden.length, 0); });
test("Änderung hier wird gesendet, auch wenn dort neuer", () => assert.deepEqual(plan([l({ gesehen: 6 })], { 1: r({ aktualisiert: 999 }) }, { 1: b() }).senden, [{ alId: 1, felder: { gesehen: 6 } }]));
test("Änderung dort wird übernommen, auch wenn hier neuer", () => { const p = plan([l()], { 1: r({ gesehen: 8 }) }, { 1: b() }); assert.equal(p.liste[0].gesehen, 8); assert.equal(p.senden.length, 0); });
test("verschiedene Felder werden zusammengeführt", () => { const p = plan([l({ bewertung: 9 })], { 1: r({ gesehen: 7 }) }, { 1: b() }); assert.equal(p.liste[0].gesehen, 7); assert.equal(p.liste[0].bewertung, 9); assert.deepEqual(p.senden[0].felder, { bewertung: 9 }); });
test("Konflikt: das Neuere gewinnt", () => { assert.equal(plan([l({ gesehen: 6 })], { 1: r({ gesehen: 8, aktualisiert: 200 }) }, { 1: b() }).liste[0].gesehen, 8); assert.equal(plan([l({ gesehen: 6 })], { 1: r({ gesehen: 8 }) }, { 1: b() }).liste[0].gesehen, 6); });
test("hier gelöscht: dort löschen", () => { const p = plan([], { 1: r() }, { 1: b() }, { 1: 100 }); assert.deepEqual(p.entfernen, [{ alId: 1, listId: 9 }]); assert.equal(p.liste.length, 0); });
test("hier gelöscht, dort danach geändert: behalten", () => assert.equal(plan([], { 1: r({ gesehen: 7, aktualisiert: 200 }) }, { 1: b() }, { 1: 100 }).liste.length, 1));
test("Liste hier verloren: nichts dort löschen, alles zurückholen", () => { const p = plan([], { 1: r() }, { 1: b() }); assert.equal(p.entfernen.length, 0); assert.equal(p.liste.length, 1); });
test("dort gelöscht: hier entfernen, außer hier geändert", () => { assert.equal(plan([l()], {}, { 1: b() }).liste.length, 0); assert.equal(plan([l({ gesehen: 6 })], {}, { 1: b() }).senden.length, 1); });
test("erstes Verbinden löscht keine Bewertung", () => assert.equal(plan([l({ bewertung: 9 })], { 1: r({ aktualisiert: 999 }) }).liste[0].bewertung, 9));
test("Einträge ohne AniList-Nummer bleiben", () => assert.equal(plan([l({ alId: undefined })], {}).liste.length, 1));
test("Notizen bleiben ohne Zustimmung lokal", () => { const p = plan([l({ notiz: "geheim" })], {}); assert.ok(!JSON.stringify(p.senden).includes("geheim")); });
test("Sammel-Anfrage", () => { const { query, werte } = baueAenderung([{ alId: 1, felder: b({ bewertung: 9 }) }], [{ alId: 2, listId: 7 }]); assert.match(query, /s0: SaveMediaListEntry\(mediaId: \$m0/); assert.equal(werte.bewertung0, 90); assert.equal(werte.x0, 7); });
