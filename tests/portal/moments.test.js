import { assertEquals } from "jsr:@std/assert@1";
import { countdownLabel, countPickedMoments, daysUntil, musicCardLine, musicProgress, STANDARD_MOMENTS, welcomeLine } from "../../assets/portal/moments.js";

Deno.test("counts real picks only", () => {
  const rows = [
    { section_id: "first-dance", spotify_url: "https://open.spotify.com/track/a" },
    { section_id: "cake-cutting", spotify_url: null, audio_url: "https://x/client-audio/k/a.mp3" },
    { section_id: "bouquet-toss", spotify_url: null, audio_url: null },              // tombstone
    { section_id: "first-dance-notes", spotify_url: null, notes: "slow" },           // notes
    { section_id: "additional-notes", notes: "hi" },
    { section_id: "admin-reply", notes: "ok" },
    { section_id: "announcement", notes: "Mr & Mrs" },
    { section_id: "custom-def-1", song_title: "__custom_def__", spotify_url: null },
    { section_id: "custom-1", spotify_url: "https://open.spotify.com/track/z" },
  ];
  assertEquals(countPickedMoments(rows), 3);
});

Deno.test("days until the wedding", () => {
  assertEquals(daysUntil("2027-06-05", new Date(2027, 5, 1, 15, 0)), 4);
  assertEquals(daysUntil("2027-06-05", new Date(2027, 5, 5, 9, 0)), 0);
  assertEquals(daysUntil("2027-06-05", new Date(2027, 5, 6)), -1);
});

Deno.test("countdown reads naturally and says nothing once the day has passed", () => {
  assertEquals(countdownLabel(30), "30 days to go");
  assertEquals(countdownLabel(2), "2 days to go");
  assertEquals(countdownLabel(1), "Tomorrow");
  assertEquals(countdownLabel(0), "Today");
  assertEquals(countdownLabel(-3), "");
});

Deno.test("daysUntil counts calendar days from local midnight", () => {
  assertEquals(daysUntil("2027-01-11", new Date(2027, 0, 10, 23, 59)), 1);
  assertEquals(daysUntil("2027-01-10", new Date(2027, 0, 10, 0, 1)), 0);
});

const link = (id) => ({ section_id: id, spotify_url: "https://open.spotify.com/track/x", audio_url: null, song_title: "x" });
const tomb = (id) => ({ section_id: id, spotify_url: null, audio_url: null, song_title: null });

Deno.test("musicProgress: an empty program has the 18 standard moments", () => {
  assertEquals(musicProgress([]), { set: 0, total: 18 });
});

Deno.test("musicProgress: matches the Music page's count", () => {
  const rows = [
    link("first-dance"), { section_id: "bride-walk", spotify_url: null, audio_url: "https://x/a.mp3", song_title: "Edit" },
    tomb("bouquet-toss"),                                                   // removed: not counted
    { section_id: "custom-def-c1", spotify_url: null, audio_url: null, song_title: "__custom_def__", notes: "Sparkler exit" },
    link("c1"),                                                             // the custom moment, set
    { section_id: "first-dance-notes", notes: "slow" }, { section_id: "additional-notes", notes: "hi" },
  ];
  assertEquals(musicProgress(rows), { set: 3, total: 18 - 1 + 1 });
});

Deno.test("musicProgress: the retired ceremony-exit counts only when it has content", () => {
  assertEquals(musicProgress([link("ceremony-exit")]), { set: 1, total: 19 });
  assertEquals(musicProgress([{ section_id: "ceremony-exit-notes", notes: "x" }]), { set: 0, total: 19 });
  assertEquals(musicProgress([{ section_id: "ceremony-exit-notes", notes: "" }]), { set: 0, total: 18 });
  assertEquals(musicProgress([link("ceremony-exit"), tomb("ceremony-exit")].slice(1)), { set: 0, total: 18 });
});

Deno.test("musicCardLine: Chris builds the program", () => {
  assertEquals(musicCardLine(null), "Your music program");
  assertEquals(musicCardLine({ set: 0, total: 18 }), "Building your perfect music program.");
  assertEquals(musicCardLine({ set: 7, total: 18 }), "7 of 18 moments set");
  assertEquals(musicCardLine({ set: 1, total: 1 }), "1 of 1 moment set");
});

Deno.test("STANDARD_MOMENTS matches the Music page's sectionProgramMap", async () => {
  const html = await Deno.readTextFile(new URL("../../spotify-selections.html", import.meta.url));
  const block = html.slice(html.indexOf("const sectionProgramMap = {"), html.indexOf("};", html.indexOf("const sectionProgramMap = {")));
  const ids = [...block.matchAll(/'([a-z-]+)':\s*\{/g)].map((m) => m[1]);
  assertEquals([...STANDARD_MOMENTS].sort(), ids.sort());
  assertEquals(/class="music-section removed" id="section-ceremony-exit"/.test(html), true, "ceremony-exit is still the retired one");
});

Deno.test("welcomeLine: greets by the name Chris gave them, or not at all", () => {
  assertEquals(welcomeLine("Danielle"), "Welcome Danielle");
  assertEquals(welcomeLine("  Hilary "), "Welcome Hilary");
  for (const none of [null, undefined, "", "  "]) assertEquals(welcomeLine(none), "");
});
