import assert from "node:assert/strict";
import test from "node:test";

import {
  findExactAlbumMatch,
  findExactArtistMatch,
  formatAlbumStats,
  formatDuration,
  formatTotalDuration,
  normalizeExact,
  normalizePlaylistUri,
  parseDurationTextToMs,
  parseLocalUri,
  reorderArray,
  splitMultiArtistRaw,
} from "../dist/.test-tmp/matching.js";
import { LocalFilesPlusStore } from "../dist/.test-tmp/storage.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("normalizeExact performs case-insensitive, trimmed, whitespace-collapsed normalization", () => {
  assert.equal(normalizeExact("  Destroy   Lonely  "), "destroy lonely");
  assert.equal(normalizeExact("DESTROY LONELY"), "destroy lonely");
  assert.equal(normalizeExact("Tyler, The Creator"), "tyler, the creator");
});

test("findExactArtistMatch matches case-insensitively and never guesses", () => {
  const candidates = [
    { name: "Destroy Lonely", uri: "spotify:artist:123" },
    { name: "Destroy Lonely Archive", uri: "spotify:artist:456" },
    { name: "Ken Carson", uri: "spotify:artist:789" },
  ];

  // Case-insensitive exact match works
  assert.deepEqual(findExactArtistMatch("destroy lonely", candidates), {
    name: "Destroy Lonely",
    uri: "spotify:artist:123",
  });

  // Partial or misspelled name MUST return null (zero guessing)
  assert.equal(findExactArtistMatch("Destroy Lonly", candidates), null);
  assert.equal(findExactArtistMatch("Destroy", candidates), null);
  assert.equal(findExactArtistMatch("Destroy Lonelyy", candidates), null);
});

test("findExactAlbumMatch matches exact album name and respects artist disambiguation", () => {
  const candidates = [
    { name: "NO STYLIST", uri: "spotify:album:ns1", artists: ["Destroy Lonely"] },
    { name: "NO STYLIST", uri: "spotify:album:ns2", artists: ["Some Other Artist"] },
    { name: "NO STYLIST (ULTRA)", uri: "spotify:album:ns3", artists: ["Destroy Lonely"] },
  ];

  // Exact album + exact artist match
  assert.deepEqual(findExactAlbumMatch("no stylist", candidates, "destroy lonely"), {
    name: "NO STYLIST",
    uri: "spotify:album:ns1",
    artists: ["Destroy Lonely"],
  });

  // Exact album name, wrong artist -> returns null instead of guessing
  assert.equal(findExactAlbumMatch("no stylist", candidates, "Playboi Carti"), null);

  // Near-miss album title -> returns null (never links "NO STYLIST" to "NO STYLIST (ULTRA)")
  assert.equal(findExactAlbumMatch("NO STYLIST ULTRA", candidates, "Destroy Lonely"), null);

  // Exact album match without artist constraint returns exact album match
  assert.equal(findExactAlbumMatch("NO STYLIST (ULTRA)", candidates)?.uri, "spotify:album:ns3");
});

test("splitMultiArtistRaw preserves commas/semicolons while full-string lookup protects comma names", () => {
  const singleCommaArtist = [{ name: "Tyler, The Creator", uri: "spotify:artist:tyler" }];
  // Checking full string first matches "Tyler, The Creator" intact
  assert.equal(
    findExactArtistMatch("tyler, the creator", singleCommaArtist)?.uri,
    "spotify:artist:tyler"
  );

  // Multi-artist split for local tags
  const parts = splitMultiArtistRaw("Destroy Lonely, Ken Carson; Homixide Gang");
  assert.deepEqual(parts, [
    { text: "Destroy Lonely", separator: ", " },
    { text: "Ken Carson", separator: "; " },
    { text: "Homixide Gang", separator: "" },
  ]);
});

test("parseLocalUri decodes Spotify local file URIs accurately", () => {
  const parsed = parseLocalUri(
    "spotify:local:Destroy+Lonely:NO+STYLIST:NEVEREVER:204"
  );
  assert.deepEqual(parsed, {
    artist: "Destroy Lonely",
    album: "NO STYLIST",
    track: "NEVEREVER",
    durationSec: 204,
  });

  const encoded = parseLocalUri(
    "spotify:local:Tyler%2C+The+Creator:IGOR:EARFQUAKE:190"
  );
  assert.deepEqual(encoded, {
    artist: "Tyler, The Creator",
    album: "IGOR",
    track: "EARFQUAKE",
    durationSec: 190,
  });

  assert.equal(parseLocalUri("spotify:track:12345"), null);
});

test("reorderArray moves tracks cleanly and preserves immutability", () => {
  const original = ["A", "B", "C", "D"];
  assert.deepEqual(reorderArray(original, 0, 2), ["B", "C", "A", "D"]);
  assert.deepEqual(reorderArray(original, 3, 1), ["A", "D", "B", "C"]);
  assert.deepEqual(original, ["A", "B", "C", "D"]);
});

test("normalizePlaylistUri canonicalizes all Spotify playlist formats", () => {
  assert.equal(
    normalizePlaylistUri("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"),
    "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
  );
  assert.equal(
    normalizePlaylistUri("spotify:user:alec:playlist:37i9dQZF1DXcBWIGoYBM5M"),
    "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
  );
  assert.equal(
    normalizePlaylistUri("/playlist/37i9dQZF1DXcBWIGoYBM5M"),
    "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
  );
  assert.equal(
    normalizePlaylistUri("37i9dQZF1DXcBWIGoYBM5M"),
    "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"
  );
  assert.equal(normalizePlaylistUri("spotify:album:12345"), null);
});

test("duration formatters produce clean album & track timestamps", () => {
  assert.equal(formatDuration(204000), "3:24");
  assert.equal(formatDuration(65000), "1:05");
  assert.equal(formatTotalDuration(3720000), "1 hr 2 min");
  assert.equal(formatTotalDuration(3600000), "1 hr");
  assert.equal(formatTotalDuration(1525000), "25 min 25 sec");
  assert.equal(formatTotalDuration(3180000), "53 min");
  assert.equal(formatAlbumStats(17, (36 * 60 + 25) * 1000), "17 songs, 36 min 25 sec");
  assert.equal(formatAlbumStats(1, 195000), "1 song, 3 min 15 sec");
  assert.equal(formatAlbumStats(0, 0), "0 songs");
  assert.equal(parseDurationTextToMs("3:24"), 204000);
  assert.equal(parseDurationTextToMs("0:45"), 45000);
  assert.equal(parseDurationTextToMs("1:02:05"), 3725000);
  assert.equal(parseDurationTextToMs("not a time"), 0);
});

test("LocalFilesPlusStore handles custom albums, explicit propagation, overrides, and JSON backup", () => {
  const store = new LocalFilesPlusStore(createMemoryStorage());
  const plUri = "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M";
  const localTrack = "spotify:local:Destroy+Lonely:NO+STYLIST:Track1:180";

  assert.equal(store.isCustomAlbum(plUri), false);
  assert.equal(store.isPlaylistExplicit(plUri), false);
  assert.equal(store.isTrackExplicit(localTrack, plUri, false), false);

  // Marking a regular playlist explicit must NOT turn it into an album
  const regularPlUri = "spotify:playlist:1111111111111111111111";
  store.updateCustomAlbum(regularPlUri, { isExplicit: true });
  assert.equal(store.isPlaylistExplicit(regularPlUri), true);
  assert.equal(store.isCustomAlbum(regularPlUri), false);
  store.updateCustomAlbum(regularPlUri, { isExplicit: false });
  assert.equal(store.getAlbumConfig(regularPlUri), null);

  // Mark as album
  assert.equal(store.toggleCustomAlbum(plUri, { customArtist: "Destroy Lonely", releaseYear: "2022" }), true);
  assert.equal(store.isCustomAlbum(plUri), true);

  // Mark album explicit -> applies E tag to every track in the album
  assert.equal(store.togglePlaylistExplicit(plUri), true);
  assert.equal(store.isTrackExplicit(localTrack, plUri, false), true);

  // Per-track override can still explicitly turn a single track off
  assert.equal(store.toggleTrackExplicit(localTrack, true, plUri), false);
  assert.equal(store.isTrackExplicit(localTrack, plUri, false), false);

  // Toggling that track back to match its explicit album clears the sticky override
  assert.equal(store.toggleTrackExplicit(localTrack, false, plUri), true);
  assert.equal(localTrack in store.getState().explicitTracks, false);

  // Setting an override and then clearing playlist track overrides restores album-wide control
  assert.equal(store.toggleTrackExplicit(localTrack, true, plUri), false);
  assert.equal(store.isTrackExplicit(localTrack, plUri, false), false);
  store.clearTrackExplicitOverrides([localTrack]);
  assert.equal(store.isTrackExplicit(localTrack, plUri, false), true);
  // Put back per-track override to test backup/restore below
  assert.equal(store.toggleTrackExplicit(localTrack, true, plUri), false);

  // Export & import into a fresh store preserves state cleanly
  const backup = store.exportJson();
  const restored = new LocalFilesPlusStore(createMemoryStorage());
  restored.importJson(backup);
  assert.equal(restored.isCustomAlbum(plUri), true);
  assert.equal(restored.isPlaylistExplicit(plUri), true);
  assert.equal(restored.getAlbumConfig(plUri)?.customArtist, "Destroy Lonely");
  assert.equal(restored.isTrackExplicit(localTrack, plUri, false), false);

  // Link cache TTL & optional artist avatar URL work
  restored.setCachedLink(
    "artist:destroy lonely",
    "spotify:artist:123",
    "Destroy Lonely",
    1000,
    "https://i.scdn.co/image/abc123"
  );
  const cachedArtist = restored.getCachedLink("artist:destroy lonely", 2000);
  assert.equal(cachedArtist?.uri, "spotify:artist:123");
  assert.equal(cachedArtist?.imageUrl, "https://i.scdn.co/image/abc123");
  assert.equal(
    restored.getCachedLink("artist:destroy lonely", 1000 + 8 * 24 * 60 * 60 * 1000),
    null
  );

  // Pruning deleted custom albums removes them cleanly
  assert.equal(restored.removeCustomAlbums([plUri, "spotify:playlist:doesnotexist"]), 1);
  assert.equal(restored.isCustomAlbum(plUri), false);
  assert.equal(restored.getAlbumConfig(plUri), null);
});
