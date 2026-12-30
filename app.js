// ===== Meine Animeliste =====
// Die Liste liegt im Speicher des Geräts (localStorage) und wird auf Wunsch über AniList abgeglichen.
const SPEICHER_KEY = "animeliste_v1";
const MANGA_KEY = "mangaliste_v1"; // eigener Platz, damit die Anime-Liste unberührt bleibt
const SYNC_KEY = "animeliste_sync_v1";
const META_KEY = "animeliste_meta_v1";
const STATUS = { schaue: "Schaue ich", geplant: "Geplant", fertig: "Abgeschlossen", pausiert: "Pausiert", abgebrochen: "Abgebrochen" };
const STATUS_MANGA = { ...STATUS, schaue: "Lese ich" };
const TAG = 86400000;

const $ = id => document.getElementById(id);
const lesen = (key, sonst) => { try { return JSON.parse(localStorage.getItem(key)) ?? sonst; } catch { return sonst; } };
const LEER_SYNC = { token: "", userId: null, name: "", basis: {}, geloescht: {}, letzter: 0, notizen: false };

const istManga = a => a.art === "manga";
const statusNamen = a => (istManga(a) ? STATUS_MANGA : STATUS);
function ladeListe() {
  const gesehen = new Set();
  return [SPEICHER_KEY, MANGA_KEY].flatMap(k => { const l = lesen(k, []); return Array.isArray(l) ? l : []; })
    .filter(a => !istManga(a) || (!gesehen.has(a.id) && gesehen.add(a.id)));
}
let liste = ladeListe();
let sync = { ...LEER_SYNC, ...lesen(SYNC_KEY, {}) };
let meta = { sicherung: 0, daten: 0, bereich: "anime", ...lesen(META_KEY, {}) };
const imBereich = a => istManga(a) === (meta.bereich === "manga");
const startFilter = () => (liste.some(a => imBereich(a) && a.status === "schaue") ? "schaue" : "alle");
let filterStatus = startFilter();

function ablegen(key, daten) {
  try { localStorage.setItem(key, JSON.stringify(daten)); }
  catch { melden("Speichern hat nicht geklappt. Ist der Speicher voll?"); }
}
const speichern = () => {
  ablegen(SPEICHER_KEY, liste.filter(a => !istManga(a)));
  ablegen(MANGA_KEY, liste.filter(istManga));
};
const syncSpeichern = () => ablegen(SYNC_KEY, sync);
const metaSpeichern = () => ablegen(META_KEY, meta);

// Kleine Hilfe, um Elemente zu bauen. Texte werden nie als HTML gelesen.
function el(tag, eigenschaften = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (k === "klick") e.addEventListener("click", v);
    else if (k === "wechsel") e.addEventListener("change", v);
    else if (k.startsWith("aria-") || k === "role") e.setAttribute(k, v);
    else e[k] = v;
  }
  e.append(...kinder.flat().filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const sicheresBild = url => (/^(https:|data:image\/)/.test(url || "") ? url : "");
function cover(a) {
  const src = sicheresBild(a.bild);
  return src ? el("img", { src, alt: "", loading: "lazy", className: "cover" }) : el("div", { className: "cover" });
}

let meldeUhr;
function melden(text, rueckgaengig) {
  const m = $("meldung"), knopf = m.querySelector("button");
  m.querySelector("span").textContent = text;
  knopf.hidden = !rueckgaengig;
  knopf.onclick = () => { m.hidden = true; rueckgaengig?.(); };
  // Ein offenes Detailblatt liegt über allem, deshalb wandert die Meldung mit hinein
  ($("blatt").open ? $("blatt") : document.body).append(m);
  m.hidden = false;
  clearTimeout(meldeUhr);
  meldeUhr = setTimeout(() => { m.hidden = true; }, rueckgaengig ? 6000 : 4000);
}

// ---------- Zeit ----------
const uhrzeit = t => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const tagesBeginn = t => new Date(t).setHours(0, 0, 0, 0);
function tagName(t) {
  const tage = Math.round((tagesBeginn(t) - tagesBeginn(Date.now())) / TAG);
  if (tage === 0) return "Heute";
  if (tage === 1) return "Morgen";
  if (tage === -1) return "Gestern";
  return new Date(t).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
}

// ---------- Einträge ----------
const finde = a => liste.find(x => (a.alId && x.alId === a.alId) || x.id === a.id);
const infoZeile = a => [a.typ, a.jahr, istManga(a) ? (a.baendeGesamt ? a.baendeGesamt + (a.baendeGesamt === 1 ? " Band" : " Bände") : "") : a.folgenGesamt ? a.folgenGesamt + (a.folgenGesamt === 1 ? " Folge" : " Folgen") : ""].filter(Boolean).join(" · ");

// Wie viele schon erschienene Folgen fehlen noch?
function offeneFolgen(a) {
  if (!a.naechste) return 0;
  const erschienen = a.naechste.zeit > Date.now() ? a.naechste.folge - 1 : a.naechste.folge;
  return Math.max(0, erschienen - a.gesehen);
}

function geaendert(a) {
  a.geaendert = Date.now();
  speichern();
  alles();
  syncBald();
}
function hinzufuegen(m, status) {
  const { hinweis, kurz, ...daten } = m;
  const a = { ...daten, gesehen: status === "fertig" && m.folgenGesamt ? m.folgenGesamt : 0, status, bewertung: 0, notiz: "" };
  if (istManga(a)) Object.assign(a, { baende: status === "fertig" && m.baendeGesamt ? m.baendeGesamt : 0, gekauft: [], de: deFuer(m) });
  liste.push(a);
  if (a.alId) { delete sync.geloescht[a.alId]; syncSpeichern(); }
  geaendert(a);
  return a;
}
function entfernen(a) {
  liste = liste.filter(x => x !== a);
  if (a.alId && sync.basis[a.alId]) { sync.geloescht[a.alId] = Date.now(); syncSpeichern(); }
  speichern(); alles(); syncBald();
}
function setzeFolgen(a, n) {
  const vorher = { gesehen: a.gesehen, status: a.status };
  n = Math.max(0, Math.floor(Number(n) || 0));
  if (a.folgenGesamt) n = Math.min(n, a.folgenGesamt);
  a.gesehen = n;
  if (a.folgenGesamt && n === a.folgenGesamt) a.status = "fertig";
  else if (n > 0 && (a.status === "geplant" || a.status === "fertig")) a.status = "schaue";
  geaendert(a);
  if (n > vorher.gesehen) melden(a.status === "fertig" ? `${a.titel}: abgeschlossen` : `${a.titel}: ${istManga(a) ? `Kapitel ${n} gelesen` : `Folge ${n} gesehen`}`, () => {
    const jetzt = finde(a);
    if (jetzt) { Object.assign(jetzt, vorher); geaendert(jetzt); }
  });
}
// Zählt gelesene Bände. Die Zahl wird nicht begrenzt, weil deutsche Ausgaben anders aufgeteilt sein können.
function setzeBaende(a, n) {
  const vorher = { baende: a.baende || 0, status: a.status };
  n = Math.min(999, Math.max(0, Math.floor(Number(n) || 0)));
  a.baende = n;
  if (a.baendeGesamt && n >= a.baendeGesamt && a.sendestatus === "FINISHED") a.status = "fertig";
  else if (n > 0 && n !== vorher.baende && (a.status === "geplant" || a.status === "fertig")) a.status = "schaue";
  geaendert(a);
  if (n > vorher.baende) melden(a.status === "fertig" ? `${a.titel}: abgeschlossen` : `${a.titel}: Band ${n} gelesen`, () => {
    const jetzt = finde(a);
    if (jetzt) { Object.assign(jetzt, vorher); geaendert(jetzt); zeigeBedienung(); }
  });
}
function setzeStatus(a, status) {
  a.status = status;
  if (status === "fertig" && a.baendeGesamt) a.baende = Math.max(a.baende || 0, a.baendeGesamt);
  if (status === "fertig" && a.folgenGesamt) a.gesehen = a.folgenGesamt;
  geaendert(a);
}

// ---------- Seiten ----------
let seite = "liste";
function zeigeSeite(name) {
  if (name === "neuigkeiten" && seite !== name) { frisch.clear(); newsAnzahl = 40; }
  seite = name;
  for (const b of document.querySelectorAll("#leiste button")) {
    b.classList.toggle("aktiv", b.dataset.seite === name);
    b.setAttribute("aria-current", b.dataset.seite === name ? "page" : "false");
  }
  for (const s of ["liste", "kalender", "neuigkeiten", "entdecken", "mehr"]) $("seite-" + s).hidden = s !== name;
  window.scrollTo(0, 0);
  alles();
  if (name === "entdecken" && !$("ergebnisse").children.length) ladeErgebnisse(true);
}
$("leiste").addEventListener("click", e => { const b = e.target.closest("button"); if (b) zeigeSeite(b.dataset.seite); });

function alles() {
  if (seite === "liste") zeigeListe();
  if (seite === "kalender") zeigeKalender();
  if (seite === "neuigkeiten") zeigeNeuigkeiten();
  if (seite === "mehr") zeigeMehr();
  if (seite === "entdecken") markiereErgebnisse();
  zeigeSyncPunkt();
  zeigeNeuZahl();
}

function chips(ziel, eintraege, aktiv, waehlen) {
  const links = ziel.scrollLeft;
  ziel.replaceChildren(...eintraege.map(([wert, text, zahl]) => el("button", {
    className: "chip" + (wert === aktiv ? " aktiv" : ""), "aria-pressed": String(wert === aktiv), klick: () => waehlen(wert),
  }, text, zahl ? el("span", { className: "zahl" }, String(zahl)) : null)));
  ziel.scrollLeft = links;
}

// Umschalter zwischen Anime und Manga, gilt für Liste, Kalender und Entdecken gemeinsam
function zeigeUmschalter() {
  for (const ziel of document.querySelectorAll(".umschalter:not(.eigen)")) ziel.replaceChildren(...[["anime", "Anime"], ["manga", "Manga"]].map(([k, v]) =>
    el("button", { className: k === meta.bereich ? "aktiv" : "", "aria-pressed": String(k === meta.bereich), klick: () => waehleBereich(k) }, v)));
}
function waehleBereich(k) {
  if (k === meta.bereich) return;
  meta.bereich = k; metaSpeichern();
  filterStatus = startFilter();
  $("filter").value = ""; $("suche").value = "";
  auswahl = k === "manga" ? "trend" : "jetzt";
  $("ergebnisse").replaceChildren(); anfrage++;
  zeigeUmschalter(); zeigeAuswahl(); alles();
  if (seite === "entdecken") ladeErgebnisse(true);
}

// ---------- Meine Liste ----------
function zeigeListe() {
  const manga = meta.bereich === "manga", meine = liste.filter(imBereich), namen = manga ? STATUS_MANGA : STATUS;
  $("sortierung").querySelector("[value=naechste]").textContent = manga ? "Nächster Band" : "Nächste Folge";
  chips($("status-chips"), [["alle", "Alle", meine.length], ...Object.entries(namen).map(([k, v]) => [k, v, meine.filter(a => a.status === k).length])],
    filterStatus, w => { filterStatus = w; zeigeListe(); });

  const suche = $("filter").value.trim().toLowerCase(), sort = $("sortierung").value;
  const zeit = a => (manga ? (kommendeBaende(a)[0] ? terminEnde(kommendeBaende(a)[0].datum) : Infinity) : a.naechste && a.naechste.zeit > Date.now() ? a.naechste.zeit : Infinity);
  const treffer = meine.filter(a => (filterStatus === "alle" || a.status === filterStatus) &&
    (!suche || [a.titel, a.titelOriginal, a.de?.n, ...(a.namen || [])].join(" ").toLowerCase().includes(suche)));
  treffer.sort((x, y) => {
    if (sort === "titel") return x.titel.localeCompare(y.titel, "de");
    if (sort === "bewertung") return y.bewertung - x.bewertung;
    if (sort === "naechste" && zeit(x) !== zeit(y)) return zeit(x) - zeit(y);
    return (y.geaendert || 0) - (x.geaendert || 0);
  });
  $("meine-liste").replaceChildren(...treffer.map(listenKarte));

  const leer = $("leer");
  leer.hidden = treffer.length > 0;
  if (!treffer.length) leer.replaceChildren(...(meine.length
    ? [el("p", {}, "Hier ist gerade nichts.")]
    : [el("p", {}, manga ? "Du hast noch keine Manga in deiner Liste." : "Deine Liste ist noch leer."), el("div", { className: "knoepfe" },
        el("button", { className: "haupt", klick: () => zeigeSeite("entdecken") }, manga ? "Manga suchen" : "Anime suchen"),
        manga ? null : el("button", { klick: () => zeigeSeite("mehr") }, "Vorhandene Liste holen"))]));
}

// Wer bisher nur Kapitel zählt, bekommt auch auf der Karte Kapitel
const zaehltKapitel = a => a.gesehen > 0 && !a.baende;
function terminZeile(t) { return `Band ${t.band}: ${terminText(t.datum)}${t.verlag ? " · " + t.verlag : ""}`; }
function mangaKarte(a) {
  const kapitel = zaehltKapitel(a), da = kapitel ? a.gesehen : a.baende || 0, gesamt = kapitel ? a.folgenGesamt : a.baendeGesamt;
  const balken = el("div"), kommt = kommendeBaende(a)[0], gekauft = a.gekauft?.length || 0;
  balken.style.width = (gesamt ? Math.min(100, da / gesamt * 100) : 0) + "%";
  return el("article", { className: "eintrag" },
    el("button", { className: "oeffnen", klick: () => oeffne(a), "aria-label": a.titel + " öffnen" }),
    cover(a),
    el("div", { className: "mitte" },
      el("h3", {}, a.titel),
      el("p", { className: "klein" }, [a.typ, gekauft ? `${gekauft} gekauft` : "", a.bewertung ? `★ ${a.bewertung}/10` : "", filterStatus === "alle" ? STATUS_MANGA[a.status] : ""].filter(Boolean).join(" · ")),
      kommt ? el("p", { className: "klein neu" }, terminZeile(kommt)) : null,
      el("div", { className: "fortschritt" }, el("div", { className: "balken" + (a.status === "fertig" ? " fertig" : "") }, balken),
        el("span", {}, `${kapitel ? "Kapitel" : "Band"} ${da} / ${gesamt || "?"}`))),
    a.status === "fertig" || (gesamt && da >= gesamt) ? null
      : el("button", { className: "plus", klick: () => (kapitel ? setzeFolgen(a, da + 1) : setzeBaende(a, da + 1)), "aria-label": `${kapitel ? "Kapitel" : "Band"} ${da + 1} von ${a.titel} als gelesen zählen` }, "+1"));
}
function listenKarte(a) {
  if (istManga(a)) return mangaKarte(a);
  const offen = offeneFolgen(a);
  const anteil = a.folgenGesamt ? Math.min(100, a.gesehen / a.folgenGesamt * 100) : 0;
  const balken = el("div"); balken.style.width = anteil + "%";
  let hinweis = "";
  if (offen && a.status === "schaue") hinweis = offen === 1 ? "1 neue Folge" : `${offen} neue Folgen`;
  else if (a.naechste && a.naechste.zeit > Date.now()) hinweis = `Folge ${a.naechste.folge}: ${tagName(a.naechste.zeit)}, ${uhrzeit(a.naechste.zeit)}`;
  return el("article", { className: "eintrag" },
    el("button", { className: "oeffnen", klick: () => oeffne(a), "aria-label": a.titel + " öffnen" }),
    cover(a),
    el("div", { className: "mitte" },
      el("h3", {}, a.titel),
      el("p", { className: "klein" }, [a.typ, a.jahr, a.bewertung ? `★ ${a.bewertung}/10` : "", filterStatus === "alle" ? STATUS[a.status] : ""].filter(Boolean).join(" · ")),
      hinweis ? el("p", { className: "klein neu" }, hinweis) : null,
      el("div", { className: "fortschritt" }, el("div", { className: "balken" + (a.status === "fertig" ? " fertig" : "") }, balken),
        el("span", {}, `${a.gesehen} / ${a.folgenGesamt || "?"}`))),
    a.folgenGesamt && a.gesehen >= a.folgenGesamt ? null
      : el("button", { className: "plus", klick: () => setzeFolgen(a, a.gesehen + 1), "aria-label": `Folge ${a.gesehen + 1} von ${a.titel} als gesehen zählen` }, "+1"));
}
$("filter").addEventListener("input", zeigeListe);
$("sortierung").addEventListener("change", zeigeListe);

// ---------- Kalender ----------
function kalenderZeile(a, text) {
  return el("button", { className: "zeile", klick: () => oeffne(a) }, cover(a), el("div", {}, el("h3", {}, a.titel), el("p", { className: "klein" }, text)));
}
function zeigeMangaKalender() {
  const jetzt = Date.now(), meine = liste.filter(a => istManga(a) && (a.status === "schaue" || a.status === "geplant"));
  const alle = meine.flatMap(a => bandTermine(a).map(t => ({ a, t, ende: terminEnde(t.datum) })));
  const text = t => [`Band ${t.band}`, t.verlag, t.preis ? t.preis.toLocaleString("de-DE", { style: "currency", currency: "EUR" }) : "", t.selbst ? "selbst eingetragen" : ""].filter(Boolean).join(" · ");
  const neulich = alle.filter(x => x.ende < jetzt && x.ende > jetzt - 100 * TAG && x.t.band > (x.a.baende || 0) && !x.a.gekauft?.includes(x.t.band)).reverse();
  const bald = alle.filter(x => x.ende >= jetzt).sort((x, y) => x.ende - y.ende || x.t.datum.length - y.t.datum.length || x.a.titel.localeCompare(y.a.titel, "de"));
  const teile = [];
  let gruppe = "";
  for (const { a, t } of bald) {
    const g = terminText(t.datum);
    if (g !== gruppe) { teile.push(el("h2", {}, g)); gruppe = g; }
    teile.push(kalenderZeile(a, text(t)));
  }
  if (neulich.length) teile.push(el("h2", {}, "Vor Kurzem erschienen, noch nicht gekauft"), ...neulich.map(({ a, t }) => kalenderZeile(a, `${text(t)} · ${terminText(t.datum)}`)));
  if (!teile.length) teile.push(el("div", { className: "leer" }, el("p", {}, meine.length ? "Für deine Manga ist gerade kein neuer Band auf Deutsch angekündigt." : "Füge Manga hinzu, dann siehst du hier die nächsten Bände auf Deutsch."),
    meine.length ? null : el("div", { className: "knoepfe" }, el("button", { className: "haupt", klick: () => zeigeSeite("entdecken") }, "Manga suchen"))));
  $("kalender").replaceChildren(...teile);
}
function zeigeKalender() {
  const manga = meta.bereich === "manga";
  $("kalender-hinweis").textContent = manga
    ? "Deutsche Bände für Manga aus „Lese ich“ und „Geplant“. Die Monate kommen aus dem Katalog der Deutschen Nationalbibliothek. Verlage können Termine verschieben."
    : "Für Anime aus „Schaue ich“ und „Geplant“. Die Zeiten gelten für die Ausstrahlung in Japan, umgerechnet in deine Uhrzeit. Bei Streaming-Anbietern kann es später sein.";
  if (manga) { zeigeMangaKalender(); return; }
  const jetzt = Date.now(), meine = liste.filter(a => !istManga(a)).filter(a => a.status === "schaue" || a.status === "geplant");
  const bald = meine.filter(a => a.naechste && a.naechste.zeit > jetzt).sort((x, y) => x.naechste.zeit - y.naechste.zeit);
  const offen = meine.filter(a => a.status === "schaue" && offeneFolgen(a)).sort((x, y) => offeneFolgen(x) - offeneFolgen(y));
  const zeile = kalenderZeile;
  const teile = [];
  if (offen.length) teile.push(el("h2", {}, "Schon erschienen"), ...offen.map(a => zeile(a, offeneFolgen(a) === 1 ? "1 Folge wartet auf dich" : `${offeneFolgen(a)} Folgen warten auf dich`)));
  let tag = "";
  for (const a of bald) {
    const t = tagName(a.naechste.zeit);
    if (t !== tag) { teile.push(el("h2", {}, t)); tag = t; }
    teile.push(zeile(a, `Folge ${a.naechste.folge} um ${uhrzeit(a.naechste.zeit)} Uhr`));
  }
  if (!teile.length) teile.push(el("div", { className: "leer" }, el("p", {}, "Von deinen Anime läuft gerade nichts Neues."),
    el("div", { className: "knoepfe" }, el("button", { className: "haupt", klick: () => { zeigeSeite("entdecken"); waehleAuswahl("jetzt"); } }, "Anime der Saison ansehen"))));
  $("kalender").replaceChildren(...teile);
}

// ---------- Entdecken ----------
const SAISONS = ["WINTER", "SPRING", "SUMMER", "FALL"];
function saisonMit(versatz) {
  const d = new Date(), n = d.getFullYear() * 4 + Math.floor(d.getMonth() / 3) + versatz;
  return { art: "saison", saison: SAISONS[n % 4], jahr: Math.floor(n / 4) };
}
const AUSWAHL = { jetzt: saisonMit(0), naechste: saisonMit(1), letzte: saisonMit(-1), trend: { art: "trend" }, beliebt: { art: "beliebt" }, beste: { art: "beste" } };
let auswahl = meta.bereich === "manga" ? "trend" : "jetzt", trefferSeite = 1, anfrage = 0;

function zeigeAuswahl() {
  const name = s => `${SAISON[s.saison]} ${s.jahr}`;
  const manga = meta.bereich === "manga";
  $("suche").setAttribute("aria-label", manga ? "Manga suchen" : "Anime suchen");
  chips($("entdecken-chips"), manga ? [["trend", "Gerade beliebt"], ["beliebt", "Die beliebtesten"], ["beste", "Am besten bewertet"]] : [["jetzt", name(AUSWAHL.jetzt)], ["naechste", name(AUSWAHL.naechste)], ["letzte", name(AUSWAHL.letzte)], ["trend", "Gerade beliebt"]], auswahl, waehleAuswahl);
}
function waehleAuswahl(w) { auswahl = w; $("suche").value = ""; zeigeAuswahl(); ladeErgebnisse(true); }

async function ladeErgebnisse(neu) {
  const nummer = ++anfrage, ziel = $("ergebnisse"), status = $("such-status");
  const was = auswahl === "suche" ? { art: "suche", suche: $("suche").value.trim() } : AUSWAHL[auswahl];
  trefferSeite = neu ? 1 : trefferSeite + 1;
  if (neu) ziel.replaceChildren();
  $("mehr-laden").hidden = true;
  status.textContent = "Lädt …";
  try {
    const { titel, weitere } = await sucheTitel(was, trefferSeite, meta.bereich === "manga");
    if (nummer !== anfrage) return; // inzwischen wurde etwas anderes gewählt
    ziel.append(...titel.map(ergebnisKarte));
    status.textContent = ziel.children.length ? "" : "Nichts gefunden. Probier den englischen oder japanischen Titel.";
    $("mehr-laden").hidden = !weitere;
  } catch (f) {
    if (nummer !== anfrage) return;
    if (!neu) trefferSeite--;
    status.textContent = f.message;
    $("mehr-laden").hidden = neu;
  }
}
function ergebnisKarte(m) {
  const karte = el("button", { className: "kachel", klick: () => oeffne(m) }, cover(m), el("span", { className: "marke" }),
    el("strong", {}, m.titel), el("span", { className: "klein" }, m.hinweis || infoZeile(m)));
  karte.anime = m;
  markiere(karte);
  return karte;
}
function markiere(karte) {
  const a = finde(karte.anime), marke = karte.querySelector(".marke");
  marke.textContent = a ? statusNamen(a)[a.status] : "";
  marke.hidden = !a;
}
const markiereErgebnisse = () => { for (const k of $("ergebnisse").children) markiere(k); };
$("such-form").addEventListener("submit", e => {
  e.preventDefault();
  if (!$("suche").value.trim()) return;
  auswahl = "suche"; zeigeAuswahl(); $("suche").blur(); ladeErgebnisse(true);
});
$("mehr-laden").addEventListener("click", () => ladeErgebnisse(false));

// ---------- Detailblatt ----------
let offenes = null, details = null;
function oeffne(m) {
  offenes = m; details = null;
  zeigeBlatt();
  if (!$("blatt").open) { $("blatt").showModal(); document.body.classList.add("fest"); }
  $("blatt").scrollTop = 0;
  if (m.alId) holeDetails(m.alId).then(d => {
    if (offenes !== m) return;
    details = d;
    const a = finde(m);
    if (a) { uebernehmeDaten(a, d.eintrag); speichern(); alles(); }
    else if (m.kurz) { delete m.kurz; Object.assign(m, d.eintrag); zeigeBlatt(); }
    zeigeInfos();
  }).catch(f => { if (offenes === m) $("infos").replaceChildren(el("p", { className: "hinweis" }, f.message)); });
}
$("blatt-zu").addEventListener("click", () => $("blatt").close());
$("blatt").addEventListener("click", e => { if (e.target === $("blatt")) $("blatt").close(); });
$("blatt").addEventListener("close", () => { offenes = null; document.body.classList.remove("fest"); document.body.append($("meldung")); });

function zeigeBlatt() {
  const m = offenes, a = finde(m);
  $("blatt-inhalt").replaceChildren(
    el("div", { className: "blatt-kopf" }, cover(m), el("div", {}, el("h2", {}, m.titel),
      m.titelOriginal && m.titelOriginal !== m.titel ? el("p", { className: "klein" }, m.titelOriginal) : null,
      el("p", { className: "klein" }, infoZeile(m)), el("div", { id: "pin-platz" }))),
    el("div", { id: "bedienung" }), el("div", { id: "deutsch" }), el("div", { id: "infos" }, el("p", { className: "hinweis" }, m.alId ? "Lädt …" : "")));
  zeigePin();
  bandModus = "gelesen"; alleBaende = false;
  zeigeBedienung();
  zeigeDeutsch();
}

// Bände zum Abhaken
let bandModus = "gelesen", alleBaende = false;
function bandFeld(a) {
  const gekauft = new Set(a.gekauft || []), gelesen = a.baende || 0, kommt = new Set(kommendeBaende(a).map(t => t.band));
  const erschienen = Math.max(a.de?.m || 0, a.baendeGesamt || 0);
  const letzter = Math.max(erschienen, gelesen + 1, ...gekauft, ...kommt, 1);
  const kaufen = bandModus === "gekauft", neu = () => { geaendert(a); zeigeBedienung(); };
  // Bei langen Reihen nur die Bände rund um den eigenen Stand zeigen
  const mitte = kaufen ? Math.max(0, ...gekauft) : gelesen, ab = alleBaende || letzter <= 21 ? 1 : Math.max(1, Math.min(mitte - 6, letzter - 20)), bis = alleBaende ? letzter : Math.min(letzter, ab + 20);
  const knoepfe = Array.from({ length: bis - ab + 1 }, (_, i) => {
    const n = ab + i, da = kaufen ? gekauft.has(n) : n <= gelesen;
    return el("button", {
      className: "band" + (n <= gelesen ? " gelesen" : "") + (gekauft.has(n) ? " gekauft" : "") + (kommt.has(n) ? " kommt" : ""), "aria-pressed": String(da),
      "aria-label": `Band ${n}${n <= gelesen ? ", gelesen" : ""}${gekauft.has(n) ? ", gekauft" : ""}${kommt.has(n) ? ", erscheint noch" : ""}`,
      klick: () => {
        if (!kaufen) { setzeBaende(a, n === gelesen ? n - 1 : n); zeigeBedienung(); return; }
        if (!gekauft.delete(n)) gekauft.add(n);
        a.gekauft = [...gekauft].sort((x, y) => x - y); neu();
      },
    }, String(n));
  });
  const bisWo = Math.max(a.de?.m || a.baendeGesamt || 0, gelesen);
  const setzeGekauft = liste => { const vorher = a.gekauft || []; a.gekauft = liste; neu(); melden(liste.length ? `Bände 1 bis ${bisWo} als gekauft markiert` : "Alle Häkchen bei „gekauft“ entfernt", () => { const j = finde(a); if (j) { j.gekauft = vorher; geaendert(j); zeigeBedienung(); } }); };
  return el("div", { className: "baende" },
    el("div", { className: "umschalter klein-um" }, ...[["gelesen", `Gelesen: ${gelesen}`], ["gekauft", `Gekauft: ${gekauft.size}`]].map(([k, v]) =>
      el("button", { className: k === bandModus ? "aktiv" : "", "aria-pressed": String(k === bandModus), klick: () => { bandModus = k; zeigeBedienung(); } }, v))),
    el("p", { className: "hinweis" }, kaufen ? "Tippe auf jeden Band, den du hast." : "Tippe auf den letzten Band, den du gelesen hast."),
    el("div", { className: "baender" }, ...knoepfe),
    el("div", { className: "knoepfe" },
      letzter > 21 ? el("button", { klick: () => { alleBaende = !alleBaende; zeigeBedienung(); } }, alleBaende ? "Weniger zeigen" : `Alle ${letzter} zeigen`) : null,
      kaufen && bisWo > 1 && gekauft.size < bisWo ? el("button", { klick: () => setzeGekauft([...new Set([...gekauft, ...Array.from({ length: bisWo }, (_, i) => i + 1)])].sort((x, y) => x - y)) }, `1 bis ${bisWo} gekauft`) : null,
      kaufen && gekauft.size > 1 ? el("button", { klick: () => setzeGekauft([]) }, "Alle entfernen") : null),
    el("p", { className: "hinweis legende" }, el("i", { className: "band gelesen" }), " gelesen ", el("i", { className: "band gekauft" }), " gekauft ", kommt.size ? [el("i", { className: "band kommt" }), " erscheint noch"] : null));
}

// Nächster Band auf Deutsch
let deutschOffen = "";
function zeigeDeutsch(offen = "") {
  deutschOffen = offen;
  const ziel = $("deutsch"), m = offenes;
  if (!ziel || !m) return;
  if (!istManga(m)) { ziel.replaceChildren(); return; }
  const a = finde(m), quelle = a || { ...m, de: deFuer(m) }, kommt = kommendeBaende(quelle), de = quelle.de;
  const schalten = w => () => zeigeDeutsch(offen === w ? "" : w);
  const zeilen = kommt.map(t => el("div", { className: "termin" }, el("strong", {}, `Band ${t.band}`), el("div", {}, el("span", {}, terminText(t.datum)),
    el("p", { className: "klein" }, [t.verlag, t.preis ? t.preis.toLocaleString("de-DE", { style: "currency", currency: "EUR" }) : "", t.isbn ? "ISBN " + t.isbn : "", t.selbst ? "selbst eingetragen" : ""].filter(Boolean).join(" · ")))));
  ziel.replaceChildren(el("div", { className: "karte" }, ...[
    el("h3", {}, "Nächster Band auf Deutsch"),
    ...(zeilen.length ? zeilen : [el("p", {}, de ? "Gerade ist kein weiterer Band angekündigt." : termine || m.de ? "In den deutschen Neuerscheinungen seit 2024 nicht gefunden. Vielleicht ist die Reihe schon komplett erschienen oder heißt auf Deutsch anders." : "Die deutschen Termine sind gerade nicht erreichbar.")]),
    de ? el("p", { className: "klein" }, `Deutsche Reihe: ${de.n} (${de.v})${de.m ? `, erschienen bis Band ${de.m}` : ""}`) : null,
    a ? el("div", { className: "knoepfe" }, el("button", { klick: schalten("termin") }, a.termin ? "Eigenen Termin ändern" : "Termin selbst eintragen"),
      termine ? el("button", { klick: schalten("reihe") }, de ? "Falsche Reihe?" : "Deutsche Reihe suchen") : null) : null,
    a && offen === "termin" ? terminFormular(a, kommt[0]) : null,
    a && offen === "reihe" ? reihenSuche(a) : null,
    zeilen.length ? el("p", { className: "hinweis" }, "Quelle: Deutsche Nationalbibliothek. Dort steht nur der Monat, und Verlage können Termine verschieben.") : null,
  ].filter(Boolean)));
}
function terminFormular(a, vorschlag) {
  const t = a.termin, band = el("input", { type: "number", min: 1, max: 999, required: true, inputMode: "numeric", value: t?.band || vorschlag?.band || (a.de?.m || a.baende || 0) + 1 });
  const datum = el("input", { type: "date", required: true, value: t?.datum || "" }), verlag = el("input", { type: "text", value: t?.verlag || a.de?.v || "", autocomplete: "off" });
  const ende = () => { geaendert(a); zeigeBedienung(); zeigeDeutsch(); };
  return el("form", { className: "formular", onsubmit: e => {
    e.preventDefault();
    a.termin = { band: Math.max(1, Math.floor(Number(band.value) || 1)), datum: datum.value, verlag: verlag.value.trim() };
    ende(); melden("Termin gespeichert");
  } }, el("label", {}, "Band", band), el("label", {}, "Datum", datum), el("label", {}, "Verlag", verlag),
  el("div", { className: "knoepfe" }, el("button", { type: "submit", className: "haupt" }, "Speichern"), t ? el("button", { type: "button", klick: () => { delete a.termin; ende(); } }, "Löschen") : null));
}
function reihenSuche(a) {
  const treffer = el("div", { className: "reihenliste" }), feld = el("input", { type: "search", placeholder: "Deutscher Titel", "aria-label": "Deutsche Reihe suchen", autocomplete: "off" });
  const nimm = key => () => { if (key === null) delete a.reihe; else a.reihe = key; a.de = deFuer(a); speichern(); alles(); zeigeBedienung(); zeigeDeutsch(); };
  feld.addEventListener("input", () => {
    const k = titelKey(feld.value);
    const gefunden = k.length < 2 ? [] : Object.keys(termine.reihen).filter(x => x.includes(k)).sort((x, y) => x.length - y.length).slice(0, 8);
    treffer.replaceChildren(...gefunden.map(x => el("button", { klick: nimm(x) }, `${termine.reihen[x].n} (${termine.reihen[x].v})`)), k.length > 1 && !gefunden.length ? el("p", { className: "hinweis" }, "Nichts gefunden.") : "");
  });
  return el("div", { className: "formular" }, feld, treffer, el("div", { className: "knoepfe" },
    a.de ? el("button", { klick: nimm("") }, "Keine deutsche Reihe") : null, a.reihe !== undefined ? el("button", { klick: nimm(null) }, "Wieder automatisch") : null));
}

// Hier geht der Manga nach dem Anime weiter
function anschlussKarte(d) {
  const manga = istManga(d.eintrag) ? d.eintrag : d.verwandt.find(v => istManga(v) && Object.hasOwn(ANSCHLUSS, v.alId));
  const x = manga && Object.hasOwn(ANSCHLUSS, manga.alId) ? ANSCHLUSS[manga.alId] : null;
  if (!x) return [];
  return [el("div", { className: "karte anschluss" }, el("h3", {}, "Nach dem Anime weiterlesen"),
    el("p", {}, x.komplett ? "Der Anime erzählt den Manga bis zum Ende. " + (x.hinweis || "") : `Nach ${x.nach} geht es mit Kapitel ${x.kapitel} weiter. Das steht in Band ${x.band}.`),
    x.komplett ? null : el("p", { className: "klein" }, `Stand: ${ANSCHLUSS_STAND}. Gezählt nach der Originalausgabe, Sonderausgaben sind anders aufgeteilt.`),
    istManga(d.eintrag) ? null : el("button", { klick: () => oeffne(manga) }, "Manga öffnen"))];
}

function zeigeBedienung() {
  const ziel = $("bedienung"), a = offenes && finde(offenes);
  if (!ziel) return;
  if (!a) {
    ziel.replaceChildren(el("p", { className: "feldname" }, "Zu deiner Liste hinzufügen als"),
      el("div", { className: "knoepfe" }, ...Object.entries(statusNamen(offenes)).map(([k, v]) => el("button", {
        className: k === "schaue" || k === "geplant" ? "haupt" : "",
        klick: () => { hinzufuegen(offenes, k); melden("Hinzugefügt: " + v); zeigeBedienung(); zeigeDeutsch(); } }, v))));
    return;
  }
  const manga = istManga(a);
  const folgen = n => { setzeFolgen(finde(a) || a, n); zeigeBedienung(); };
  const eingabe = el("input", { type: "number", min: 0, value: a.gesehen, inputMode: "numeric", "aria-label": manga ? "Gelesene Kapitel" : "Gesehene Folgen", wechsel: e => folgen(e.target.value) });
  const sterne = el("div", { className: "sterne", role: "group", "aria-label": "Bewertung" }, ...Array.from({ length: 10 }, (_, i) => {
    const w = i + 1;
    return el("button", { className: (w % 2 ? "links" : "rechts") + (a.bewertung >= w ? " voll" : ""), "aria-label": `${w} von 10`, "aria-pressed": String(a.bewertung === w),
      klick: () => { a.bewertung = a.bewertung === w ? 0 : w; geaendert(a); zeigeBedienung(); } }, el("span", { "aria-hidden": "true" }, "★"));
  }));
  ziel.replaceChildren(
    el("label", { className: "feld" }, el("span", { className: "feldname" }, "Status"),
      el("select", { wechsel: e => { setzeStatus(a, e.target.value); zeigeBedienung(); } }, ...Object.entries(statusNamen(a)).map(([k, v]) => el("option", { value: k, selected: k === a.status }, v)))),
    manga ? bandFeld(a) : "",
    el("div", { className: "feld" }, el("span", { className: "feldname" }, manga ? "Kapitel" : "Folgen"),
      el("div", { className: "zaehler" }, el("button", { klick: () => folgen(a.gesehen - 1), "aria-label": manga ? "Ein Kapitel zurück" : "Eine Folge zurück" }, "−"), eingabe,
        el("span", {}, "/ " + (a.folgenGesamt || "?")), el("button", { klick: () => folgen(a.gesehen + 1), "aria-label": manga ? "Ein Kapitel weiter" : "Eine Folge weiter" }, "+"))),
    el("div", { className: "feld" }, el("span", { className: "feldname" }, "Bewertung" + (a.bewertung ? ` ${a.bewertung}/10` : "")), sterne),
    el("label", { className: "notiz" }, el("span", { className: "feldname" }, "Notiz"),
      el("textarea", { rows: 2, value: a.notiz || "", placeholder: manga ? "Nur für dich, z. B. wo du ihn liest" : "Nur für dich, z. B. wo du ihn schaust", wechsel: e => { a.notiz = e.target.value.trim(); geaendert(a); } })),
    el("button", { className: "gefahr", klick: () => {
      if (!confirm(`„${a.titel}“ aus deiner Liste entfernen?`)) return;
      entfernen(a); $("blatt").close();
    } }, "Aus der Liste entfernen"));
}

function zeigeInfos() {
  const d = details, a = d.eintrag, reihe = (titel, eintraege) => eintraege.length ? [el("h3", {}, titel), el("div", { className: "reihe" }, ...eintraege.map(ergebnisKarte))] : [];
  const fakten = [SENDESTATUS[a.sendestatus], a.naechste ? `Folge ${a.naechste.folge}: ${tagName(a.naechste.zeit)}, ${uhrzeit(a.naechste.zeit)} Uhr` : "",
    d.studio, d.schnitt ? `Ø ${(d.schnitt / 10).toLocaleString("de-DE", { minimumFractionDigits: 1 })}/10 bei AniList` : "", a.dauer ? `${a.dauer} Min. pro Folge` : ""].filter(Boolean);
  $("infos").replaceChildren(
    ...anschlussKarte(d),
    el("p", {}, fakten.join(" · ")),
    el("div", { className: "marken" }, ...a.genres.map(g => el("span", {}, GENRE[g] || g))),
    ...(d.text ? [el("h3", {}, "Worum geht’s? (Englisch)"), el("p", { className: "text", lang: "en" }, d.text)] : []),
    ...reihe("Gehört dazu", d.verwandt), ...reihe("Könnte dir auch gefallen", d.empfohlen),
    el("p", {}, el("a", { href: d.link, target: "_blank", rel: "noopener" }, "Bei AniList ansehen")));
}

// ---------- Mehr: Statistik, Abgleich, Sicherung ----------
function zeigeMehr() {
  const anime = liste.filter(a => !istManga(a)), manga = liste.filter(istManga);
  const folgen = anime.reduce((s, a) => s + (a.gesehen || 0), 0);
  const minuten = anime.reduce((s, a) => s + (a.gesehen || 0) * (a.dauer || (a.typ === "Film" ? 100 : 24)), 0);
  const bewertet = anime.filter(a => a.bewertung > 0);
  const zahl = n => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const kachel = (w, t) => el("div", { className: "wert" }, el("strong", {}, w), el("span", {}, t));
  const balken = (titel, daten) => {
    const max = Math.max(1, ...daten.map(d => d[1]));
    return daten.length ? el("div", { className: "karte" }, el("h3", {}, titel), el("dl", { className: "diagramm" }, ...daten.flatMap(([name, n]) => {
      const b = el("i"); b.style.width = n / max * 100 + "%";
      return [el("dt", {}, name), el("dd", {}, el("span", { className: "bahn" }, n ? b : null), el("span", {}, zahl(n)))];
    }))) : null;
  };
  const genres = {};
  for (const a of anime) if (a.gesehen) for (const g of a.genres || []) genres[g] = (genres[g] || 0) + 1;
  $("statistik").replaceChildren(...[
    el("div", { className: "werte" }, kachel(zahl(anime.length), "Anime"), kachel(zahl(folgen), "Folgen gesehen"),
      kachel(minuten >= 2880 ? "ca. " + zahl(minuten / 1440) : "ca. " + zahl(minuten / 60), minuten >= 2880 ? "Tage geschaut" : "Stunden geschaut"),
      kachel(bewertet.length ? zahl(bewertet.reduce((s, a) => s + a.bewertung, 0) / bewertet.length) : "–", "Ø Bewertung")),
    manga.length ? el("div", { className: "werte" }, kachel(zahl(manga.length), "Manga"), kachel(zahl(manga.reduce((s, a) => s + (a.baende || 0), 0)), "Bände gelesen"),
      kachel(zahl(manga.reduce((s, a) => s + (a.gekauft?.length || 0), 0)), "Bände gekauft"), kachel(zahl(manga.reduce((s, a) => s + (a.gesehen || 0), 0)), "Kapitel gelesen")) : null,
    anime.length ? balken("Anime nach Status", Object.entries(STATUS).map(([k, v]) => [v, anime.filter(a => a.status === k).length])) : null,
    balken("Deine häufigsten Anime-Genres", Object.entries(genres).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([g, n]) => [GENRE[g] || g, n])),
    bewertet.length ? balken("Deine Anime-Bewertungen", [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(w => [w + " von 10", bewertet.filter(a => a.bewertung === w).length])) : null,
  ].filter(Boolean));

  $("sicherung-text").textContent = meta.sicherung
    ? "Letzte Sicherung: " + new Date(meta.sicherung).toLocaleDateString("de-DE") + "."
    : "Du hast auf diesem Gerät noch keine Sicherung gemacht.";
  zeigeSyncBereich();
}

$("sichern").addEventListener("click", async () => {
  const name = `animeliste-${new Date().toLocaleDateString("sv-SE")}.json`;
  const datei = new File([JSON.stringify([...liste, ...(pins.length ? [{ pins: pins.map(({ id, titel, bild, art }) => ({ id, titel, bild, art })) }] : [])], null, 2)], name, { type: "application/json" });
  const fertig = () => { meta.sicherung = Date.now(); metaSpeichern(); zeigeMehr(); };
  // Auf dem iPhone über "Teilen" (z. B. "In Dateien sichern"), am PC als Download
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [datei] })) {
    try { await navigator.share({ files: [datei] }); fertig(); } catch (f) { if (f.name !== "AbortError") melden("Teilen hat nicht geklappt."); }
    return;
  }
  const link = el("a", { href: URL.createObjectURL(datei), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  fertig();
});

// Nur bekannte Felder mit passenden Typen übernehmen
function pruefeEintrag(e) {
  if (!e || typeof e !== "object" || typeof e.titel !== "string" || !["string", "number"].includes(typeof e.id)) return null;
  const zahl = (x, max = Infinity) => (Number.isFinite(x) ? Math.min(max, Math.max(0, Math.floor(x))) : 0);
  const text = x => (typeof x === "string" ? x : "");
  return {
    id: e.id, alId: zahl(e.alId) || undefined, titel: e.titel, titelOriginal: text(e.titelOriginal), bild: sicheresBild(text(e.bild)), typ: text(e.typ),
    jahr: zahl(e.jahr) || null, folgenGesamt: zahl(e.folgenGesamt) || null, dauer: zahl(e.dauer) || null,
    genres: Array.isArray(e.genres) ? e.genres.filter(g => typeof g === "string") : [], sendestatus: text(e.sendestatus),
    naechste: Number.isFinite(e.naechste?.folge) && Number.isFinite(e.naechste?.zeit) ? { folge: e.naechste.folge, zeit: e.naechste.zeit } : null,
    gesehen: zahl(e.gesehen), status: Object.hasOwn(STATUS, e.status) ? e.status : "geplant", bewertung: zahl(e.bewertung, 10),
    notiz: text(e.notiz), geaendert: zahl(e.geaendert) || Date.now(),
    ...(e.art === "manga" ? {
      art: "manga", baende: zahl(e.baende, 999), baendeGesamt: zahl(e.baendeGesamt) || null, namen: Array.isArray(e.namen) ? e.namen.filter(n => typeof n === "string") : [],
      gekauft: Array.isArray(e.gekauft) ? [...new Set(e.gekauft.filter(n => Number.isInteger(n) && n > 0 && n < 1000))].sort((x, y) => x - y) : [],
      ...(typeof e.reihe === "string" ? { reihe: e.reihe } : {}),
      ...(Number.isInteger(e.termin?.band) && /^\d{4}-\d{2}-\d{2}$/.test(e.termin.datum) ? { termin: { band: e.termin.band, datum: e.termin.datum, verlag: text(e.termin.verlag) } } : {}),
    } : {}),
  };
}
$("laden-datei").addEventListener("change", async e => {
  const datei = e.target.files[0];
  e.target.value = "";
  if (!datei) return;
  let neu, neuePins = [];
  try {
    const daten = JSON.parse(await datei.text());
    if (!Array.isArray(daten)) throw 0;
    neu = daten.map(pruefeEintrag).filter(Boolean);
    neuePins = daten.flatMap(d => (Array.isArray(d?.pins) ? d.pins : [])).map(pruefePin).filter(Boolean);
    if (!neu.length && !neuePins.length) throw 0;
  } catch { melden("Das ist keine gesicherte Animeliste."); return; }
  const frage = !liste.length ? `${neu.length} Titel aus der Sicherung laden?`
    : `${neu.length} Titel aus der Sicherung laden? Gleiche Titel bekommen den Stand aus der Sicherung, alle anderen in deiner Liste bleiben.`;
  if (!confirm(frage)) return;
  for (const n of neu) {
    const alt = finde(n);
    if (alt) Object.assign(alt, n, { alId: n.alId || alt.alId, geaendert: Date.now() }); else liste.push(n);
    if (n.alId) delete sync.geloescht[n.alId];
  }
  for (const p of neuePins) if (!pinVon(p.id)) pins.push(p);
  pinsSpeichern(); pruefePins();
  termineAnwenden(); syncSpeichern(); speichern(); alles();
  melden(`${neu.length} Titel geladen`);
  meta.daten = 0;
  await aktualisiereDaten();
  syncBald();
});

// ---------- Anime-Daten auffrischen ----------
function uebernehmeDaten(a, d) {
  for (const k of ["alId", "titel", "titelOriginal", "bild", "typ", "jahr", "folgenGesamt", "dauer", "genres", "sendestatus", "naechste", ...(istManga(d) ? ["baendeGesamt", "namen"] : [])]) {
    if (k === "naechste" || (d[k] !== null && d[k] !== "" && d[k] !== undefined)) a[k] = d[k];
  }
}
// ---------- Deutsche Termine ----------
// Direkt aus dem Repository, damit auch die Version am PC und jeder tägliche Stand ohne Umweg ankommt
const TERMIN_ORTE = ["https://raw.githubusercontent.com/glutero98-ops/animeliste/main/daten/termine.json", ...(location.protocol.startsWith("http") ? ["daten/termine.json"] : [])];
let termine = null, termineGeholt = 0;
function deFuer(m) {
  if (!termine) return m.de || null;
  const key = m.reihe !== undefined ? m.reihe : findeReihe(termine.reihen, [m.titel, m.titelOriginal, ...(m.namen || [])]);
  const r = key && Object.hasOwn(termine.reihen, key) ? termine.reihen[key] : null;
  return r ? { n: r.n, v: r.v, m: r.m, b: r.b } : null;
}
// Merkt sich den Stand am Eintrag, damit er auch ohne Internet da ist
function termineAnwenden() {
  if (!termine) return false;
  let neu = false;
  for (const a of liste) if (istManga(a)) {
    const de = deFuer(a);
    if (JSON.stringify(de) !== JSON.stringify(a.de ?? null)) { a.de = de; neu = true; }
  }
  return neu;
}
async function holeTermine() {
  if (Date.now() - termineGeholt < 6 * 3600000) return;
  termineGeholt = Date.now();
  for (const ort of TERMIN_ORTE) try {
    const r = await fetch(ort);
    const d = r.ok ? await r.json() : null;
    if (!d?.reihen) continue;
    termine = d;
    if (termineAnwenden()) { speichern(); alles(); }
    if (offenes && !deutschOffen) { zeigeDeutsch(); if (!$("bedienung")?.contains(document.activeElement)) zeigeBedienung(); }
    return;
  } catch { /* nächster Ort */ }
  termineGeholt = 0; // offline: beim nächsten Öffnen wieder
}

let datenLaufen = null;
function aktualisiereDaten() {
  return datenLaufen ??= (async () => {
    const ohne = liste.filter(a => !a.alId);
    if (!liste.length || (!ohne.length && Date.now() - meta.daten < 3 * 3600000)) return;
    try {
      // Alte Einträge kennen nur die MyAnimeList-Nummer: AniList-Nummer nachschlagen
      for (const a of ohne) if (/^al\d+$/.test(a.id)) a.alId = Number(a.id.slice(2));
      const mal = ohne.filter(a => !a.alId && Number.isInteger(a.id)).map(a => a.id);
      const gefunden = mal.length ? await holeViele(mal, "idMal_in") : [];
      const rest = liste.filter(a => a.alId).map(a => a.alId);
      if (rest.length && Date.now() - meta.daten >= 3 * 3600000) gefunden.push(...await holeViele(rest));
      for (const d of gefunden) { const a = finde(d); if (a) uebernehmeDaten(a, d); }
      meta.daten = Date.now();
      termineAnwenden(); metaSpeichern(); speichern(); alles();
    } catch { /* offline oder Limit: beim nächsten Öffnen wieder */ }
  })().finally(() => { datenLaufen = null; });
}

// ---------- Abgleich ----------
let syncLaeuft = false, syncNochmal = false, syncUhr, syncText = "", syncFehler = "";
const syncFelder = () => ["status", "gesehen", "bewertung", "baende", ...(sync.notizen ? ["notiz"] : [])];
function syncBald(ms = 4000) { if (sync.token) { clearTimeout(syncUhr); syncUhr = setTimeout(abgleichen, ms); } }
const warte = ms => new Promise(r => setTimeout(r, ms));

async function abgleichen() {
  if (!sync.token) return;
  if (syncLaeuft) { syncNochmal = true; return; }
  syncLaeuft = true; syncFehler = ""; syncText = "Wird abgeglichen …"; zeigeSync();
  const token = sync.token;
  try {
    await aktualisiereDaten();
    const fern = await holeFerneListe(sync.userId, token);
    if (sync.token !== token) return; // inzwischen abgemeldet
    const felder = syncFelder();
    // Gekaufte Bände reisen in der Notiz mit, wenn Notizen abgeglichen werden
    const mitNotiz = sync.notizen, vorher = new Map(liste.map(a => [a.alId, a])), alteBasis = sync.basis;
    const plan = planeAbgleich({ liste: mitNotiz ? liste.map(a => (istManga(a) ? { ...a, notiz: notizMitBaenden(a) } : a)) : liste, fern, basis: sync.basis, geloescht: sync.geloescht, felder });
    // Schutz: nie still den Großteil der Liste löschen
    if (plan.verschwunden.length > 5 && plan.verschwunden.length > liste.length / 2 &&
        !confirm(`Bei AniList fehlen ${plan.verschwunden.length} Titel aus deiner Liste. Auch hier entfernen? „Abbrechen“ behält sie und lädt sie wieder hoch.`)) {
      for (const a of plan.verschwunden) { plan.liste.push(a); plan.senden.push({ alId: a.alId, felder: Object.fromEntries(felderFuer(a, felder).map(f => [f, wert(a, f)])) }); }
    }
    for (const a of plan.liste) if (istManga(a)) {
      const alt = vorher.get(a.alId), teile = trenneNotiz(a.notiz);
      if (mitNotiz || !alt) Object.assign(a, teile);
      // Beim ersten Abgleich der Notizen die gekauften Bände beider Geräte zusammenlegen
      if (mitNotiz && alt?.gekauft?.length && alteBasis[a.alId]?.notiz === undefined) {
        const alle = [...new Set([...alt.gekauft, ...a.gekauft])].sort((x, y) => x - y);
        if (alle.length > a.gekauft.length) { a.gekauft = alle; syncNochmal = true; }
      }
    }
    liste = plan.liste; sync.basis = plan.basis;
    termineAnwenden();
    for (const id of Object.keys(sync.geloescht)) if (!plan.entfernen.some(e => e.alId === Number(id))) delete sync.geloescht[id];
    speichern(); syncSpeichern(); alles();

    const auftraege = [...plan.entfernen.map(e => ({ e })), ...plan.senden.map(s => ({ s }))];
    let offen = 0;
    for (let i = 0; i < auftraege.length; i += 20) {
      if (auftraege.length > 20) { syncText = `Wird übertragen: ${i} von ${auftraege.length}`; zeigeSync(); }
      const teil = auftraege.slice(i, i + 20), senden = teil.filter(t => t.s).map(t => t.s), weg = teil.filter(t => t.e).map(t => t.e);
      const { query, werte } = baueAenderung(senden, weg);
      let d;
      for (let versuch = 0; ; versuch++) {
        try { d = await abfragen(query, werte, { token, teilweise: true }); break; }
        catch (f) { if (f.art !== "limit" || versuch > 2) throw f; syncText = "Kurze Pause, AniList bremst …"; zeigeSync(); await warte((f.warten + 1) * 1000); }
      }
      if (sync.token !== token) return;
      senden.forEach((s, n) => {
        const r = d["s" + n];
        if (!r) { offen++; return; }
        const zurueck = { status: VON_ANILIST[r.status], gesehen: r.progress || 0, baende: r.progressVolumes || 0, bewertung: Math.round(r.score || 0), notiz: r.notes || "" };
        const a = liste.find(x => x.alId === s.alId);
        sync.basis[s.alId] = Object.fromEntries((a ? felderFuer(a, felder) : felder).map(f => [f, zurueck[f]]));
        if (a) for (const f of Object.keys(s.felder)) if (f === "notiz" && istManga(a)) { if (notizMitBaenden(a) === s.felder.notiz) Object.assign(a, trenneNotiz(zurueck.notiz)); } else if (wert(a, f) === s.felder[f]) a[f] = zurueck[f];
      });
      weg.forEach((e, n) => { if (d["d" + n]?.deleted) { delete sync.basis[e.alId]; delete sync.geloescht[e.alId]; } else offen++; });
      speichern(); syncSpeichern();
      if (i + 20 < auftraege.length) await warte(1500);
    }
    sync.letzter = Date.now(); syncSpeichern();
    if (offen) syncFehler = `${offen} Änderungen konnten nicht übertragen werden. Ich versuche es beim nächsten Mal wieder.`;
  } catch (f) {
    if (f.art === "anmeldung" && sync.token === token) { sync.token = ""; syncSpeichern(); }
    syncFehler = f instanceof ApiFehler ? f.message : "Der Abgleich hat nicht geklappt.";
    if (!(f instanceof ApiFehler)) console.error(f);
  } finally {
    syncLaeuft = false; syncText = "";
    alles();
    if (syncNochmal) { syncNochmal = false; syncBald(); }
  }
}

function zeigeSync() { zeigeSyncPunkt(); if (seite === "mehr") zeigeSyncBereich(); }
function zeigeSyncPunkt() {
  const p = $("sync-punkt");
  p.hidden = !sync.userId;
  p.textContent = syncLaeuft ? "Abgleich …" : syncFehler || !sync.token ? "Abgleich prüfen" : "Abgeglichen";
  p.classList.toggle("warnung", !syncLaeuft && Boolean(syncFehler || !sync.token));
}
$("sync-punkt").addEventListener("click", () => zeigeSeite("mehr"));

function zeigeSyncBereich() {
  const ziel = $("sync-bereich");
  if (ziel.contains(document.activeElement) && document.activeElement.tagName === "INPUT" && document.activeElement.type === "text") return;
  if (!ANILIST_APP_NUMMER) { ziel.replaceChildren(el("p", {}, "Der Abgleich wird gerade noch eingerichtet.")); return; }
  if (sync.token) {
    ziel.replaceChildren(
      el("p", {}, `Verbunden als ${sync.name}. ` + (syncLaeuft ? syncText : sync.letzter ? `Zuletzt abgeglichen: ${tagName(sync.letzter)}, ${uhrzeit(sync.letzter)} Uhr.` : "")),
      syncFehler ? el("p", { className: "warnung" }, syncFehler) : "",
      el("label", { className: "schalter" }, el("input", { type: "checkbox", checked: sync.notizen, wechsel: e => { sync.notizen = e.target.checked; syncSpeichern(); syncBald(0); } }),
        el("span", {}, "Auch Notizen und gekaufte Bände abgleichen (sie können dann in deinem AniList-Profil sichtbar sein)")),
      el("div", { className: "knoepfe" }, el("button", { className: "haupt", disabled: syncLaeuft, klick: abgleichen }, "Jetzt abgleichen"),
        el("button", { klick: () => {
          if (!confirm("Verbindung auf diesem Gerät trennen? Deine Liste bleibt hier und bei AniList erhalten.")) return;
          sync = { ...LEER_SYNC, basis: {}, geloescht: {} }; syncSpeichern(); syncFehler = ""; alles();
        } }, "Trennen")));
    return;
  }
  const feld = el("input", { type: "text", placeholder: "Code hier einfügen", "aria-label": "Code von AniList", autocomplete: "off", spellcheck: false });
  ziel.replaceChildren(
    syncFehler ? el("p", { className: "warnung" }, syncFehler) : "",
    el("p", {}, "Verbinde iPhone und PC mit demselben AniList-Konto. Dann haben beide immer dieselbe Liste."),
    el("ol", {}, el("li", {}, el("a", { href: `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(ANILIST_APP_NUMMER)}&response_type=token`, target: "_blank", rel: "noopener" }, "AniList öffnen"), " und auf „Authorize“ tippen."),
      el("li", {}, "Den langen Code dort komplett kopieren."), el("li", {}, "Hierher zurückkommen, einfügen und verbinden.")),
    el("form", { className: "werkzeug", onsubmit: e => { e.preventDefault(); verbinden(feld); } }, feld, el("button", { type: "submit", className: "haupt" }, "Verbinden")));
}
async function verbinden(feld) {
  const token = feld.value.match(/[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/)?.[0];
  if (!token) { melden("Das sieht nicht nach dem ganzen Code aus."); return; }
  try {
    const k = await holeKonto(token);
    if (sync.userId !== k.id) sync = { ...LEER_SYNC, basis: {}, geloescht: {} };
    Object.assign(sync, { token, userId: k.id, name: k.name });
    syncFehler = ""; feld.blur(); syncSpeichern();
    await abgleichen();
  } catch (f) { melden(f.art === "anmeldung" || f.art === "server" ? "AniList hat den Code nicht angenommen. Bitte kopiere ihn noch einmal komplett." : f.message); }
}

// ---------- Anpinnen und Neuigkeiten ----------
// Pins liegen nur auf dem Gerät. Jeder Pin steht für ein ganzes Franchise: ids sind alle Teile, namen alle Schreibweisen.
const PIN_KEY = "animeliste_pins_v1", NEWS_KEY = "animeliste_news_v1";
const NEWS_ORT = "https://raw.githubusercontent.com/glutero98-ops/animeliste/neuigkeiten-daten/neuigkeiten.json";
function pruefePin(p) {
  if (!Number.isInteger(p?.id) || p.id < 1 || typeof p.titel !== "string") return null;
  const texte = x => (Array.isArray(x) ? x.filter(t => typeof t === "string") : []);
  return { id: p.id, titel: p.titel, bild: sicheresBild(p.bild), art: p.art === "manga" ? "manga" : "anime", ids: [...new Set([p.id, ...(Array.isArray(p.ids) ? p.ids.filter(Number.isInteger) : [])])],
    namen: texte(p.namen).length ? texte(p.namen) : namenVon([{ title: { romaji: p.titel } }]), neu: Array.isArray(p.neu) ? p.neu.filter(n => Number.isInteger(n?.alId) && typeof n.titel === "string" && Number.isFinite(n.zeit)) : [],
    geprueft: Number.isFinite(p.geprueft) ? p.geprueft : 0 };
}
const ladePins = () => { const l = lesen(PIN_KEY, []); return Array.isArray(l) ? l.map(pruefePin).filter(Boolean) : []; };
const pruefeNews = d => ({ stand: Number(d?.stand) || 0, gelesen: Array.isArray(d?.gelesen) ? d.gelesen : [], meldungen: (Array.isArray(d?.meldungen) ? d.meldungen : [])
  .filter(m => typeof m?.titel === "string" && Number.isFinite(m.zeit) && /^https:\/\/www\.(anime2you|manga-passion)\.de\//.test(m.link)) });
let pins = ladePins(), news = pruefeNews(lesen(NEWS_KEY, {}));
let newsGeholt = 0, newsModus = "dich", newsArt = "alle", newsAnzahl = 40, pinPruefung = null;
const frisch = new Set(); // was beim Öffnen der Seite neu war, bleibt so lange markiert
const pinsSpeichern = () => { dichMerker = null; ablegen(PIN_KEY, pins); };
const newsSpeichern = () => { dichMerker = null; ablegen(NEWS_KEY, { ...news, meldungen: news.meldungen.slice(0, 600) }); };
const pinVon = alId => pins.find(p => p.ids.includes(alId));

// Aus Neuigkeiten heraus sind nur Titel und Bild bekannt, der Rest wird beim Öffnen geladen
const oeffneKurz = x => oeffne(finde(x) || { genres: [], ...x, kurz: true });

// Meldungen zu angepinnten Reihen: Artikel und bei AniList neu eingetragene Teile
let dichMerker = null;
function fuerDich() {
  if (dichMerker) return dichMerker;
  const artikel = news.meldungen.flatMap(m => { const p = pins.find(x => passt(m.titel, x.namen)); return p ? [{ ...m, key: m.link, pin: p }] : []; });
  const teile = pins.flatMap(p => p.neu.map(n => ({ key: "al" + n.alId, zeit: n.zeit, teil: n, pin: p })));
  return dichMerker = [...artikel, ...teile].sort((x, y) => y.zeit - x.zeit);
}
// Fanartikel stehen in der Liste, lösen aber keine Zahl am Knopf aus
const ungelesen = () => { const da = new Set(news.gelesen); return fuerDich().filter(m => m.rubrik !== "Merchandise" && !da.has(m.key)); };
function alsGelesen(meldungen) {
  const da = new Set(news.gelesen), neu = meldungen.filter(m => !da.has(m.key));
  if (!neu.length) return;
  // Alte Merker fallen weg, sobald die Meldung nicht mehr geliefert wird
  const gibtEs = new Set([...news.meldungen.map(m => m.link), ...pins.flatMap(p => p.neu.map(n => "al" + n.alId))]);
  news.gelesen = [...news.gelesen.filter(k => gibtEs.has(k)), ...neu.map(m => m.key)];
  newsSpeichern();
}
function zeigeNeuZahl() {
  const z = $("neu-zahl"), n = pins.length && seite !== "neuigkeiten" ? ungelesen().length : 0;
  z.hidden = !n; z.textContent = n > 99 ? "99+" : n;
  z.setAttribute("aria-label", n === 1 ? "1 neue Meldung" : `${n} neue Meldungen`);
}

function zeigePin() {
  const ziel = $("pin-platz"), m = offenes;
  if (!ziel || !m?.alId) return;
  const pin = pinVon(m.alId);
  ziel.replaceChildren(el("button", { className: "pin" + (pin ? " aktiv" : ""), "aria-pressed": String(Boolean(pin)), klick: () => { if (pin) loesePin(pin); else pinne(m); } },
    el("span", { "aria-hidden": "true" }, pin ? "★" : "☆"), pin ? " Angepinnt" : " Anpinnen"));
}
function pinne(m) {
  const pin = pruefePin({ id: m.alId, titel: ohneStaffel(m.titel) || m.titel, bild: m.bild, art: istManga(m) ? "manga" : "anime", namen: namenVon([{ title: { romaji: m.titelOriginal, english: m.titel }, synonyms: m.namen }]) });
  pins.push(pin); pinsSpeichern();
  alsGelesen(fuerDich().filter(x => x.pin === pin)); // Älteres soll nicht als neu zählen
  alles(); zeigePin();
  melden(`${pin.titel} angepinnt. Neues dazu steht unter „Neuigkeiten“.`);
  // Läuft gerade schon eine Prüfung, kennt sie diesen Pin noch nicht
  pruefePins().then(() => { if (pins.some(p => !p.geprueft)) pruefePins(); });
}
function loesePin(pin) {
  const platz = pins.indexOf(pin);
  pins = pins.filter(p => p !== pin); pinsSpeichern(); alles(); zeigePin();
  melden(`${pin.titel} nicht mehr angepinnt`, () => { if (!pinVon(pin.id)) pins.splice(platz, 0, pin); pinsSpeichern(); alles(); zeigePin(); });
}

// Sucht zu jedem Pin alle Teile des Franchise und merkt sich neu angekündigte
function pruefePins() {
  return pinPruefung ??= (async () => {
    const faellig = pins.filter(p => Date.now() - p.geprueft > 12 * 3600000);
    if (!faellig.length) return;
    const netz = await holeNetz(faellig.flatMap(p => p.ids));
    for (const { id } of faellig) {
      const pin = pins.find(p => p.id === id), teile = teileVon(id, netz).filter(t => !t.isAdult);
      if (!pin || !teile.length) continue;
      const deutsch = teile.filter(t => t.type === "MANGA").map(t => deFuer(umwandeln(t))?.n).filter(Boolean);
      if (pin.geprueft) {
        const da = new Set(pin.neu.map(n => n.alId));
        pin.neu.push(...neueTeile(pin.ids, teile).filter(t => !da.has(t.id)).map(t => { const u = umwandeln(t); return { alId: u.alId, id: u.id, art: istManga(u) ? "manga" : "anime", titel: u.titel, titelOriginal: u.titelOriginal, bild: u.bild, typ: u.typ, jahr: t.startDate?.year || null, zeit: Date.now() }; }));
      }
      pin.neu = pin.neu.filter(n => n.zeit > Date.now() - 90 * TAG);
      const erster = !pin.geprueft;
      pin.ids = [...new Set([...pin.ids, ...teile.map(t => t.id)])];
      pin.namen = [...new Set([...namenVon(teile), ...namenVon(deutsch.map(n => ({ title: { romaji: n } })))])];
      pin.geprueft = Date.now();
      dichMerker = null;
      if (erster) alsGelesen(fuerDich().filter(x => x.pin === pin));
    }
    // Zwei Pins aus demselben Franchise zusammenlegen
    pins = pins.filter((p, i) => !pins.slice(0, i).some(q => q.ids.includes(p.id)));
    pinsSpeichern(); alles(); zeigePin();
  })().catch(() => { /* offline oder Limit: beim nächsten Öffnen wieder */ }).finally(() => {
    pinPruefung = null;
  });
}
async function holeNews() {
  if (Date.now() - newsGeholt < 20 * 60000) return;
  newsGeholt = Date.now();
  try {
    const r = await fetch(NEWS_ORT), d = r.ok ? pruefeNews(await r.json()) : null;
    if (!d?.meldungen.length) throw 0;
    news = { ...d, gelesen: news.gelesen };
    newsSpeichern(); alles();
  } catch { newsGeholt = 0; if (seite === "neuigkeiten") zeigeNeuigkeiten(); }
}

function meldungZeile(m) {
  const neu = frisch.has(m.key) ? el("span", { className: "neu-punkt" }, "Neu") : null, wann = `${uhrzeit(m.zeit)} Uhr`;
  if (m.teil) return el("button", { className: "zeile", klick: () => oeffneKurz(m.teil) }, cover(m.teil), el("div", {}, el("h3", {}, `Neu bei AniList: ${m.teil.titel}`),
    el("p", { className: "klein" }, neu, [m.teil.typ, m.teil.jahr, m.pin.titel].filter(Boolean).join(" · "))));
  return el("a", { className: "zeile", href: m.link, target: "_blank", rel: "noopener" }, m.pin ? cover(m.pin) : null, el("div", {}, el("h3", {}, m.titel),
    el("p", { className: "klein" }, neu, [m.quelle, wann, m.pin?.titel].filter(Boolean).join(" · "))));
}
const NEWS_ART = { alle: "Alle", anime: "Anime", manga: "Manga in Deutschland", international: "Manga und Anime aus Japan" };
function zeigeNeuigkeiten() {
  const dich = newsModus === "dich";
  $("news-umschalter").replaceChildren(...[["dich", "Für dich"], ["alle", "Alle"]].map(([k, v]) =>
    el("button", { className: k === newsModus ? "aktiv" : "", "aria-pressed": String(k === newsModus), klick: () => { newsModus = k; newsAnzahl = 40; zeigeNeuigkeiten(); } }, v)));
  let meldungen;
  if (dich) {
    const neu = ungelesen();
    for (const m of neu) frisch.add(m.key);
    meldungen = fuerDich();
    alsGelesen(meldungen);
    $("news-oben").replaceChildren(pins.length ? el("div", { className: "reihe pins" }, ...pins.map(p => el("button", { className: "kachel", klick: () => oeffneKurz({ id: p.art === "manga" ? "m" + p.id : "al" + p.id, alId: p.id, art: p.art, titel: p.titel, bild: p.bild }) }, cover(p), el("strong", {}, p.titel)))) : "");
  } else {
    meldungen = news.meldungen.filter(m => newsArt === "alle" || m.art === newsArt).map(m => ({ ...m, key: m.link }));
    const ziel = $("news-oben").querySelector(".chips") || el("div", { className: "chips", role: "group", "aria-label": "Art der Meldungen" });
    if (!ziel.isConnected) $("news-oben").replaceChildren(ziel);
    chips(ziel, Object.entries(NEWS_ART), newsArt, w => { newsArt = w; newsAnzahl = 40; zeigeNeuigkeiten(); });
  }
  const teile = [];
  let tag = "";
  for (const m of meldungen.slice(0, newsAnzahl)) {
    const t = tagName(m.zeit);
    if (t !== tag) { teile.push(el("h2", {}, t)); tag = t; }
    teile.push(meldungZeile(m));
  }
  if (!teile.length) teile.push(el("div", { className: "leer" }, ...(!news.meldungen.length && !dich ? [el("p", {}, newsGeholt ? "Lädt …" : "Die Meldungen sind gerade nicht erreichbar.")]
    : !pins.length ? [el("p", {}, "Pinne Anime oder Manga an, dann steht hier alles Neue dazu: neue Staffeln, Filme, Bände und mehr."), el("p", {}, "Öffne dafür einen Titel und tippe auf „☆\u00a0Anpinnen“. Das gilt für die ganze Reihe."),
      el("div", { className: "knoepfe" }, el("button", { className: "haupt", klick: () => zeigeSeite("liste") }, "Zu meiner Liste"))]
    : [el("p", {}, "Zu deinen angepinnten Reihen gibt es gerade nichts Neues.")])));
  $("news-liste").replaceChildren(...teile);
  $("news-mehr").hidden = meldungen.length <= newsAnzahl;
  $("news-hinweis").textContent = news.stand ? `Stand: ${tagName(news.stand)}, ${uhrzeit(news.stand)} Uhr. Ein Tipp auf eine Überschrift öffnet den Artikel.` : "";
}
$("news-mehr").addEventListener("click", () => { newsAnzahl += 40; zeigeNeuigkeiten(); });

// ---------- Start ----------
zeigeUmschalter();
zeigeAuswahl();
zeigeSeite("liste");
navigator.storage?.persist?.().catch(() => {});
const auffrischen = () => { holeTermine().then(pruefePins); holeNews(); aktualisiereDaten(); if (sync.token && Date.now() - sync.letzter > 30000) syncBald(0); };
auffrischen();
document.addEventListener("visibilitychange", () => { if (!document.hidden) { alles(); auffrischen(); } });
addEventListener("online", auffrischen);
// Falls die App in zwei Fenstern offen ist
addEventListener("storage", e => {
  if (e.key === SPEICHER_KEY || e.key === MANGA_KEY) liste = ladeListe();
  else if (e.key === PIN_KEY) { pins = ladePins(); dichMerker = null; }
  else if (e.key === NEWS_KEY) { news = pruefeNews(lesen(NEWS_KEY, {})); dichMerker = null; }
  else if (e.key === SYNC_KEY) sync = { ...LEER_SYNC, ...lesen(SYNC_KEY, {}) };
  else return;
  alles();
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js");
