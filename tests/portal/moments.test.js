import { assertEquals } from "jsr:@std/assert@1";
import { countdownLabel, countPickedMoments, daysUntil } from "../../assets/portal/moments.js";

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
