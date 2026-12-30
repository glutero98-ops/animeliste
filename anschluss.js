// ===== Hier geht der Manga nach dem Anime weiter =====
// Schlüssel: AniList-Nummer des Manga. Aufgenommen ist nur, wo mindestens zwei unabhängige
// Übersichten dasselbe Kapitel nennen (geprüft am 30.12.2026):
// furansujapon.com/en/manga-to-anime-guides, bessatsu.com/en/continue, otakupeople.com/read-next,
// nerdsnack.com/best-manga-to-read-after-watching-the-anime
const ANSCHLUSS_STAND = "Dezember 2026";
const ANSCHLUSS = {
  101517: { nach: "Staffel 3", kapitel: 181, band: 21 }, // Jujutsu Kaisen
  105778: { nach: "dem Film „Reze Arc“", kapitel: 53, band: 7 }, // Chainsaw Man
  118586: { nach: "Staffel 2", kapitel: 81, band: 9 }, // Frieren
  132029: { nach: "Staffel 2", kapitel: 72, band: 9 }, // Dandadan
  108556: { nach: "Staffel 3", kapitel: 88, band: 13 }, // Spy x Family
  117195: { nach: "Staffel 3", kapitel: 127, band: 13 }, // Oshi no Ko
  106130: { nach: "Staffel 2", kapitel: 150, band: 18 }, // Blue Lock
  125828: { nach: "Staffel 1", kapitel: 75, band: 9 }, // Sakamoto Days
  100994: { nach: "Staffel 2", kapitel: 90, band: 10 }, // Hell's Paradise
  144946: { nach: "Staffel 1", kapitel: 88, band: 11 }, // Gachiakuta
  101583: { nach: "Staffel 2", kapitel: 86, band: 11 }, // My Dress-Up Darling
  86082: { nach: "Staffel 1", kapitel: 53, band: 8 }, // Delicious in Dungeon
  30642: { nach: "Staffel 2", kapitel: 101, band: 15 }, // Vinland Saga
  132182: { nach: "Staffel 1", kapitel: 81, band: 10 }, // Blue Box
  65243: { nach: "dem Film „The Dumpster Battle“", kapitel: 326, band: 37 }, // Haikyu!!
  30026: { nach: "der Serie von 2011", kapitel: 340, band: 32 }, // Hunter x Hunter
  33378: { nach: "Staffel 3", kapitel: 76, band: 19 }, // Kimi ni Todoke
  97852: { nach: "Staffel 2", kapitel: 130, band: 10 }, // Komi can't communicate
  86551: { nach: "Staffel 2", kapitel: 61, band: 11 }, // Made in Abyss
  86635: { nach: "dem Film „The First Kiss That Never Ends“", kapitel: 152, band: 16 }, // Kaguya-sama
  87423: { nach: "Staffel 1", kapitel: 38, band: 5 }, // The Promised Neverland
  98263: { nach: "Staffel 1", kapitel: 24, band: 5 }, // Atelier of Witch Hat
  87216: { nach: "dem ersten Film „Infinity Castle“", kapitel: 157, band: 18 }, // Demon Slayer
  53390: { komplett: true }, // Attack on Titan
  85486: { komplett: true }, // My Hero Academia
  30021: { komplett: true }, // Death Note
  30025: { komplett: true, hinweis: "Das gilt für „Brotherhood“. Die Serie von 2003 erzählt eine andere Geschichte." }, // Fullmetal Alchemist
  98416: { komplett: true }, // Dr. Stone
  86310: { komplett: true }, // Fire Force
  30012: { komplett: true }, // Bleach
};
