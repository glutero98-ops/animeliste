const test = require("node:test"), assert = require("node:assert");
const { liesFeed, liesMangaPassion, pruefe, zusammenfuehren } = require("../werkzeuge/neuigkeiten-holen.js");
const jetzt = Date.parse("2026-12-30T12:00:00Z");

test("RSS-Feed lesen", () => {
  const [m] = liesFeed(`<channel><title>X</title><item><title>»A &amp; B&#8220; kommt</title><link>https://www.anime2you.de/news/1/a/</link>
    <pubDate>Wed, 30 Dec 2026 11:04:25 +0000</pubDate><category><![CDATA[ADN]]></category></item></channel>`);
  assert.deepEqual(m, { titel: "»A & B“ kommt", link: "https://www.anime2you.de/news/1/a/", zeit: Date.parse("2026-12-30T11:04:25Z"), rubrik: "ADN" });
});
test("Manga Passion lesen", () => {
  const q = { name: "Manga Passion", art: "manga", basis: "https://www.manga-passion.de/" };
  const roh = liesMangaPassion(`<article itemScope=""><a href="/news/2/b"><img alt=""/></a><time class="x" dateTime="2026-12-27T17:15:00Z" itemProp="datePublished">Sonntag</time>
    <h3 class="y" itemProp="headline"><a itemProp="url" href="/news/2/b">Lizenz: „Slip“ erscheint</a></h3><p>Text</p></article>`);
  assert.deepEqual(pruefe(roh, q, jetzt), [{ titel: "Lizenz: „Slip“ erscheint", link: "https://www.manga-passion.de/news/2/b", zeit: Date.parse("2026-12-27T17:15:00Z"), quelle: "Manga Passion", art: "manga" }]);
});
test("Fremde und unvollständige Links fallen weg", () => {
  const q = { name: "Q", art: "anime", basis: "https://www.anime2you.de/" };
  const m = { titel: "T", zeit: jetzt };
  assert.equal(pruefe([{ ...m, link: "javascript:alert(1)" }, { ...m, link: "https://boese.example/" }, { ...m, link: "" }, { ...m, link: "/news/1", zeit: NaN }], q, jetzt).length, 0);
});
test("Zusammenführen ohne Doppelte und ohne Altes", () => {
  const m = (link, tage, titel = "") => ({ link, titel, zeit: jetzt - tage * 86400000 });
  assert.deepEqual(zusammenfuehren([m("a", 5), m("alt", 100)], [m("b", 1), m("a", 5, "neu")], jetzt), [m("b", 1), m("a", 5, "neu")]);
});
