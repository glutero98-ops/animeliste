// ===== Meine Animeliste =====
// Die Liste liegt im Speicher des Geräts (localStorage) und wird auf Wunsch über AniList abgeglichen.
const SPEICHER_KEY = "animeliste_v1";
const SYNC_KEY = "animeliste_sync_v1";
const META_KEY = "animeliste_meta_v1";
const STATUS = { schaue: "Schaue ich", geplant: "Geplant", fertig: "Abgeschlossen", pausiert: "Pausiert", abgebrochen: "Abgebrochen" };
const TAG = 86400000;

const $ = id => document.getElementById(id);
const lesen = (key, sonst) => { try { return JSON.parse(localStorage.getItem(key)) ?? sonst; } catch { return sonst; } };
const LEER_SYNC = { token: "", userId: null, name: "", basis: {}, geloescht: {}, letzter: 0, notizen: false };

let liste = lesen(SPEICHER_KEY, []);
if (!Array.isArray(liste)) liste = [];
let sync = { ...LEER_SYNC, ...lesen(SYNC_KEY, {}) };
let meta = { sicherung: 0, daten: 0, ...lesen(META_KEY, {}) };
let filterStatus = "schaue";
if (!liste.some(a => a.status === "schaue")) filterStatus = "alle";

function ablegen(key, daten) {
  try { localStorage.setItem(key, JSON.stringify(daten)); }
  catch { melden("Speichern hat nicht geklappt. Ist der Speicher voll?"); }
}
const speichern = () => ablegen(SPEICHER_KEY, liste);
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
  return new Date(t).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
}

// ---------- Einträge ----------
const finde = a => liste.find(x => (a.alId && x.alId === a.alId) || x.id === a.id);
const infoZeile = a => [a.typ, a.jahr, a.folgenGesamt ? a.folgenGesamt + (a.folgenGesamt === 1 ? " Folge" : " Folgen") : ""].filter(Boolean).join(" · ");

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
  const { hinweis, ...daten } = m;
  const a = { ...daten, gesehen: status === "fertig" && m.folgenGesamt ? m.folgenGesamt : 0, status, bewertung: 0, notiz: "" };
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
  if (n > vorher.gesehen) melden(a.status === "fertig" ? `${a.titel}: abgeschlossen` : `${a.titel}: Folge ${n} gesehen`, () => {
    const jetzt = finde(a);
    if (jetzt) { Object.assign(jetzt, vorher); geaendert(jetzt); }
  });
}
function setzeStatus(a, status) {
  a.status = status;
  if (status === "fertig" && a.folgenGesamt) a.gesehen = a.folgenGesamt;
  geaendert(a);
}

// ---------- Seiten ----------
let seite = "liste";
function zeigeSeite(name) {
  seite = name;
  for (const b of document.querySelectorAll("#leiste button")) {
    b.classList.toggle("aktiv", b.dataset.seite === name);
    b.setAttribute("aria-current", b.dataset.seite === name ? "page" : "false");
  }
  for (const s of ["liste", "kalender", "entdecken", "mehr"]) $("seite-" + s).hidden = s !== name;
  window.scrollTo(0, 0);
  alles();
  if (name === "entdecken" && !$("ergebnisse").children.length) ladeErgebnisse(true);
}
$("leiste").addEventListener("click", e => { const b = e.target.closest("button"); if (b) zeigeSeite(b.dataset.seite); });

function alles() {
  if (seite === "liste") zeigeListe();
  if (seite === "kalender") zeigeKalender();
  if (seite === "mehr") zeigeMehr();
  if (seite === "entdecken") markiereErgebnisse();
  zeigeSyncPunkt();
}

function chips(ziel, eintraege, aktiv, waehlen) {
  const links = ziel.scrollLeft;
  ziel.replaceChildren(...eintraege.map(([wert, text, zahl]) => el("button", {
    className: "chip" + (wert === aktiv ? " aktiv" : ""), "aria-pressed": String(wert === aktiv), klick: () => waehlen(wert),
  }, text, zahl ? el("span", { className: "zahl" }, String(zahl)) : null)));
  ziel.scrollLeft = links;
}

// ---------- Meine Liste ----------
function zeigeListe() {
  chips($("status-chips"), [["alle", "Alle", liste.length], ...Object.entries(STATUS).map(([k, v]) => [k, v, liste.filter(a => a.status === k).length])],
    filterStatus, w => { filterStatus = w; zeigeListe(); });

  const suche = $("filter").value.trim().toLowerCase(), sort = $("sortierung").value;
  const zeit = a => (a.naechste && a.naechste.zeit > Date.now() ? a.naechste.zeit : Infinity);
  const treffer = liste.filter(a => (filterStatus === "alle" || a.status === filterStatus) &&
    (!suche || (a.titel + " " + (a.titelOriginal || "")).toLowerCase().includes(suche)));
  treffer.sort((x, y) => {
    if (sort === "titel") return x.titel.localeCompare(y.titel, "de");
    if (sort === "bewertung") return y.bewertung - x.bewertung;
    if (sort === "naechste" && zeit(x) !== zeit(y)) return zeit(x) - zeit(y);
    return (y.geaendert || 0) - (x.geaendert || 0);
  });
  $("meine-liste").replaceChildren(...treffer.map(listenKarte));

  const leer = $("leer");
  leer.hidden = treffer.length > 0;
  if (!treffer.length) leer.replaceChildren(...(liste.length
    ? [el("p", {}, "Hier ist gerade nichts.")]
    : [el("p", {}, "Deine Liste ist noch leer."), el("div", { className: "knoepfe" },
        el("button", { className: "haupt", klick: () => zeigeSeite("entdecken") }, "Anime suchen"),
        el("button", { klick: () => zeigeSeite("mehr") }, "Vorhandene Liste holen"))]));
}

function listenKarte(a) {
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

// ---------- Neue Folgen ----------
function zeigeKalender() {
  const jetzt = Date.now(), meine = liste.filter(a => a.status === "schaue" || a.status === "geplant");
  const bald = meine.filter(a => a.naechste && a.naechste.zeit > jetzt).sort((x, y) => x.naechste.zeit - y.naechste.zeit);
  const offen = meine.filter(a => a.status === "schaue" && offeneFolgen(a)).sort((x, y) => offeneFolgen(x) - offeneFolgen(y));
  const zeile = (a, text) => el("button", { className: "zeile", klick: () => oeffne(a) }, cover(a), el("div", {}, el("h3", {}, a.titel), el("p", { className: "klein" }, text)));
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
const AUSWAHL = { jetzt: saisonMit(0), naechste: saisonMit(1), letzte: saisonMit(-1), trend: { art: "trend" } };
let auswahl = "jetzt", trefferSeite = 1, anfrage = 0;

function zeigeAuswahl() {
  const name = s => `${SAISON[s.saison]} ${s.jahr}`;
  chips($("entdecken-chips"), [["jetzt", name(AUSWAHL.jetzt)], ["naechste", name(AUSWAHL.naechste)], ["letzte", name(AUSWAHL.letzte)], ["trend", "Gerade beliebt"]], auswahl, waehleAuswahl);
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
    const { anime, weitere } = await sucheAnime(was, trefferSeite);
    if (nummer !== anfrage) return; // inzwischen wurde etwas anderes gewählt
    ziel.append(...anime.map(ergebnisKarte));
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
  marke.textContent = a ? STATUS[a.status] : "";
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
    if (a) { uebernehmeDaten(a, d.anime); speichern(); alles(); }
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
      el("p", { className: "klein" }, infoZeile(m)))),
    el("div", { id: "bedienung" }), el("div", { id: "infos" }, el("p", { className: "hinweis" }, m.alId ? "Lädt …" : "")));
  zeigeBedienung(a);
}

function zeigeBedienung() {
  const ziel = $("bedienung"), a = offenes && finde(offenes);
  if (!ziel) return;
  if (!a) {
    ziel.replaceChildren(el("p", { className: "feldname" }, "Zu deiner Liste hinzufügen als"),
      el("div", { className: "knoepfe" }, ...Object.entries(STATUS).map(([k, v]) => el("button", {
        className: k === "schaue" || k === "geplant" ? "haupt" : "",
        klick: () => { hinzufuegen(offenes, k); melden("Hinzugefügt: " + v); zeigeBedienung(); } }, v))));
    return;
  }
  const folgen = n => { setzeFolgen(finde(a) || a, n); zeigeBedienung(); };
  const eingabe = el("input", { type: "number", min: 0, value: a.gesehen, inputMode: "numeric", "aria-label": "Gesehene Folgen", wechsel: e => folgen(e.target.value) });
  const sterne = el("div", { className: "sterne", role: "group", "aria-label": "Bewertung" }, ...Array.from({ length: 10 }, (_, i) => {
    const w = i + 1;
    return el("button", { className: (w % 2 ? "links" : "rechts") + (a.bewertung >= w ? " voll" : ""), "aria-label": `${w} von 10`, "aria-pressed": String(a.bewertung === w),
      klick: () => { a.bewertung = a.bewertung === w ? 0 : w; geaendert(a); zeigeBedienung(); } }, el("span", { "aria-hidden": "true" }, "★"));
  }));
  ziel.replaceChildren(
    el("label", { className: "feld" }, el("span", { className: "feldname" }, "Status"),
      el("select", { wechsel: e => { setzeStatus(a, e.target.value); zeigeBedienung(); } }, ...Object.entries(STATUS).map(([k, v]) => el("option", { value: k, selected: k === a.status }, v)))),
    el("div", { className: "feld" }, el("span", { className: "feldname" }, "Folgen"),
      el("div", { className: "zaehler" }, el("button", { klick: () => folgen(a.gesehen - 1), "aria-label": "Eine Folge zurück" }, "−"), eingabe,
        el("span", {}, "/ " + (a.folgenGesamt || "?")), el("button", { klick: () => folgen(a.gesehen + 1), "aria-label": "Eine Folge weiter" }, "+"))),
    el("div", { className: "feld" }, el("span", { className: "feldname" }, "Bewertung" + (a.bewertung ? ` ${a.bewertung}/10` : "")), sterne),
    el("label", { className: "notiz" }, el("span", { className: "feldname" }, "Notiz"),
      el("textarea", { rows: 2, value: a.notiz || "", placeholder: "Nur für dich, z. B. wo du ihn schaust", wechsel: e => { a.notiz = e.target.value.trim(); geaendert(a); } })),
    el("button", { className: "gefahr", klick: () => {
      if (!confirm(`„${a.titel}“ aus deiner Liste entfernen?`)) return;
      entfernen(a); $("blatt").close();
    } }, "Aus der Liste entfernen"));
}

function zeigeInfos() {
  const d = details, a = d.anime, reihe = (titel, eintraege) => eintraege.length ? [el("h3", {}, titel), el("div", { className: "reihe" }, ...eintraege.map(ergebnisKarte))] : [];
  const fakten = [SENDESTATUS[a.sendestatus], a.naechste ? `Folge ${a.naechste.folge}: ${tagName(a.naechste.zeit)}, ${uhrzeit(a.naechste.zeit)} Uhr` : "",
    d.studio, d.schnitt ? `Ø ${(d.schnitt / 10).toLocaleString("de-DE", { minimumFractionDigits: 1 })}/10 bei AniList` : "", a.dauer ? `${a.dauer} Min. pro Folge` : ""].filter(Boolean);
  $("infos").replaceChildren(
    el("p", {}, fakten.join(" · ")),
    el("div", { className: "marken" }, ...a.genres.map(g => el("span", {}, GENRE[g] || g))),
    ...(d.text ? [el("h3", {}, "Worum geht’s? (Englisch)"), el("p", { className: "text", lang: "en" }, d.text)] : []),
    ...reihe("Gehört dazu", d.verwandt), ...reihe("Könnte dir auch gefallen", d.empfohlen),
    el("p", {}, el("a", { href: d.link, target: "_blank", rel: "noopener" }, "Bei AniList ansehen")));
}

// ---------- Mehr: Statistik, Abgleich, Sicherung ----------
function zeigeMehr() {
  const folgen = liste.reduce((s, a) => s + (a.gesehen || 0), 0);
  const minuten = liste.reduce((s, a) => s + (a.gesehen || 0) * (a.dauer || (a.typ === "Film" ? 100 : 24)), 0);
  const bewertet = liste.filter(a => a.bewertung > 0);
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
  for (const a of liste) if (a.gesehen) for (const g of a.genres || []) genres[g] = (genres[g] || 0) + 1;
  $("statistik").replaceChildren(...[
    el("div", { className: "werte" }, kachel(zahl(liste.length), "Anime"), kachel(zahl(folgen), "Folgen gesehen"),
      kachel(minuten >= 2880 ? "ca. " + zahl(minuten / 1440) : "ca. " + zahl(minuten / 60), minuten >= 2880 ? "Tage geschaut" : "Stunden geschaut"),
      kachel(bewertet.length ? zahl(bewertet.reduce((s, a) => s + a.bewertung, 0) / bewertet.length) : "–", "Ø Bewertung")),
    liste.length ? balken("Nach Status", Object.entries(STATUS).map(([k, v]) => [v, liste.filter(a => a.status === k).length])) : null,
    balken("Deine häufigsten Genres", Object.entries(genres).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([g, n]) => [GENRE[g] || g, n])),
    bewertet.length ? balken("Deine Bewertungen", [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(w => [w + " von 10", bewertet.filter(a => a.bewertung === w).length])) : null,
  ].filter(Boolean));

  $("sicherung-text").textContent = meta.sicherung
    ? "Letzte Sicherung: " + new Date(meta.sicherung).toLocaleDateString("de-DE") + "."
    : "Du hast auf diesem Gerät noch keine Sicherung gemacht.";
  zeigeSyncBereich();
}

$("sichern").addEventListener("click", async () => {
  const name = `animeliste-${new Date().toLocaleDateString("sv-SE")}.json`;
  const datei = new File([JSON.stringify(liste, null, 2)], name, { type: "application/json" });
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
  };
}
$("laden-datei").addEventListener("change", async e => {
  const datei = e.target.files[0];
  e.target.value = "";
  if (!datei) return;
  let neu;
  try {
    const daten = JSON.parse(await datei.text());
    if (!Array.isArray(daten)) throw 0;
    neu = daten.map(pruefeEintrag).filter(Boolean);
    if (!neu.length) throw 0;
  } catch { melden("Das ist keine gesicherte Animeliste."); return; }
  const frage = !liste.length ? `${neu.length} Anime aus der Sicherung laden?`
    : `${neu.length} Anime aus der Sicherung laden? Gleiche Anime bekommen den Stand aus der Sicherung, alle anderen in deiner Liste bleiben.`;
  if (!confirm(frage)) return;
  for (const n of neu) {
    const alt = finde(n);
    if (alt) Object.assign(alt, n, { alId: n.alId || alt.alId, geaendert: Date.now() }); else liste.push(n);
    if (n.alId) delete sync.geloescht[n.alId];
  }
  syncSpeichern(); speichern(); alles();
  melden(`${neu.length} Anime geladen`);
  meta.daten = 0;
  await aktualisiereDaten();
  syncBald();
});

// ---------- Anime-Daten auffrischen ----------
function uebernehmeDaten(a, d) {
  for (const k of ["alId", "titel", "titelOriginal", "bild", "typ", "jahr", "folgenGesamt", "dauer", "genres", "sendestatus", "naechste"]) {
    if (k === "naechste" || (d[k] !== null && d[k] !== "" && d[k] !== undefined)) a[k] = d[k];
  }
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
      metaSpeichern(); speichern(); alles();
    } catch { /* offline oder Limit: beim nächsten Öffnen wieder */ }
  })().finally(() => { datenLaufen = null; });
}

// ---------- Abgleich ----------
let syncLaeuft = false, syncNochmal = false, syncUhr, syncText = "", syncFehler = "";
const syncFelder = () => ["status", "gesehen", "bewertung", ...(sync.notizen ? ["notiz"] : [])];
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
    const plan = planeAbgleich({ liste, fern, basis: sync.basis, geloescht: sync.geloescht, felder });
    // Schutz: nie still den Großteil der Liste löschen
    if (plan.verschwunden.length > 5 && plan.verschwunden.length > liste.length / 2 &&
        !confirm(`Bei AniList fehlen ${plan.verschwunden.length} Anime aus deiner Liste. Auch hier entfernen? „Abbrechen“ behält sie und lädt sie wieder hoch.`)) {
      for (const a of plan.verschwunden) { plan.liste.push(a); plan.senden.push({ alId: a.alId, felder: Object.fromEntries(felder.map(f => [f, wert(a, f)])) }); }
    }
    liste = plan.liste; sync.basis = plan.basis;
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
        const zurueck = { status: VON_ANILIST[r.status], gesehen: r.progress || 0, bewertung: Math.round(r.score || 0), notiz: r.notes || "" };
        sync.basis[s.alId] = Object.fromEntries(felder.map(f => [f, zurueck[f]]));
        const a = liste.find(x => x.alId === s.alId);
        if (a) for (const f of Object.keys(s.felder)) if (wert(a, f) === s.felder[f]) a[f] = zurueck[f];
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
        el("span", {}, "Auch Notizen abgleichen (sie können dann in deinem AniList-Profil sichtbar sein)")),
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

// ---------- Start ----------
zeigeAuswahl();
zeigeSeite("liste");
navigator.storage?.persist?.().catch(() => {});
const auffrischen = () => { aktualisiereDaten(); if (sync.token && Date.now() - sync.letzter > 30000) syncBald(0); };
auffrischen();
document.addEventListener("visibilitychange", () => { if (!document.hidden) { alles(); auffrischen(); } });
addEventListener("online", auffrischen);
// Falls die App in zwei Fenstern offen ist
addEventListener("storage", e => {
  if (e.key === SPEICHER_KEY) liste = lesen(SPEICHER_KEY, []);
  else if (e.key === SYNC_KEY) sync = { ...LEER_SYNC, ...lesen(SYNC_KEY, {}) };
  else return;
  alles();
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js");
