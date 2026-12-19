import test from "node:test";
import assert from "node:assert/strict";

import {
  categoryLabel,
  getAllFoundItems,
  getDeskInfo,
  HotelDeskStore,
  searchFoundItems,
  VALID_CATEGORIES,
} from "../js/hotel-data.js";

test("DESK_INFO returns canonical fictional Hotel metadata and claimBaseUrl", () => {
  const desk = getDeskInfo();
  assert.equal(desk.partnerId, "hotel");
  assert.equal(desk.name, "Harborview Grand Hotel (Demo)");
  assert.equal(desk.claimBaseUrl, "http://127.0.0.1:8083/#track-claim");
  assert.equal(desk.isDemo, true);
  assert.equal(desk.areas.length, 5);

  // Returning a defensive copy prevents external mutation
  desk.areas.push("Injected");
  assert.equal(getDeskInfo().areas.length, 5);
});

test("inventory has six unique HOT-2026- records covering all five hotel areas and four categories without PII", () => {
  const items = getAllFoundItems();
  assert.equal(items.length, 6);
  assert.equal(new Set(items.map((i) => i.id)).size, 6);

  const categoriesSeen = new Set();
  const combinedLocations = items.map((i) => i.location.toLowerCase()).join(" | ");

  for (const item of items) {
    assert.ok(item.id.startsWith("HOT-2026-"), `Expected HOT-2026- prefix, got ${item.id}`);
    assert.ok(VALID_CATEGORIES.includes(item.category), `Invalid category: ${item.category}`);
    assert.equal(item.categoryLabel, categoryLabel(item.category));
    assert.equal(item.claimUrl, `http://127.0.0.1:8083/#track-claim?ref=${item.id}`);
    assert.equal(item.verificationRequired, true);
    assert.equal(item.status, "held_at_desk");
    assert.equal("characteristics" in item, false);
    assert.equal("serialNumber" in item, false);
    assert.equal("guestName" in item, false);
    assert.equal("roomNumber" in item, false);
    categoriesSeen.add(item.category);
  }

  for (const cat of VALID_CATEGORIES) {
    assert.ok(categoriesSeen.has(cat), `Expected at least one item in category ${cat}`);
  }

  assert.match(combinedLocations, /lobby/);
  assert.match(combinedLocations, /guest rooms/);
  assert.match(combinedLocations, /restaurant/);
  assert.match(combinedLocations, /swimming pool/);
  assert.match(combinedLocations, /conference suites/);
});

test("searchFoundItems handles regression queries, strict AND matching, hyphens, plurals, and numeric tokens", () => {
  const cases = [
    ["Empty query", "", "all", true, 6],
    ["Undefined query", undefined, "all", true, 6],
    ["Undefined category", "leather", undefined, true, 2],
    ["Null query", null, "all", false, undefined],
    ["Null category", "scarf", null, false, undefined],
    ["Non-string query", 123, "all", false, undefined],
    ["Invalid category", "scarf", "invalid", false, undefined],
    ["Excessively long query", "a".repeat(201), "all", false, undefined],
    ["Case insensitive", "NAVY SILK SCARF", "all", true, 1],
    ["Single word: lobby", "lobby", "all", true, 2],
    ["Combined filter: lobby + accessories", "lobby", "accessories", true, 1],
    ["Combined filter: lobby + electronics", "lobby", "electronics", true, 1],
    ["Numeric token: Floor 9", "Floor 9", "all", true, 1],
    ["Hyphenated: USB-C", "USB-C", "all", true, 1],
    ["Space-separated: usb c", "usb c", "all", true, 1],
    ["Hyphenated: navy-blue", "navy-blue", "all", true, 1],
    ["Space-separated: navy blue", "navy blue", "all", true, 1],
    ["Plural: chargers", "chargers", "all", true, 1],
    ["Plural: totes", "totes", "all", true, 1],
    ["Plural: binders", "binders", "all", true, 1],
    ["Singular prefix: earbud", "earbud", "all", true, 1],
    ["Area search: swimming pool", "swimming pool", "all", true, 1],
    ["Area search: conference suites", "conference suites", "all", true, 1],
    ["Area search: restaurant", "restaurant", "all", true, 1],
    ["Conflicting attributes still retrieve plausible core object (Tier 2)", "black leather scarf", "all", true, 1],
    ["Conservative short token avoids substring false positive", "red", "all", true, 0],
    ["No match", "green umbrella", "all", true, 0],
    ["Exact ID lookup", "HOT-2026-0318", "all", true, 1],
  ];

  for (const [label, q, cat, expOk, expCount] of cases) {
    const res = searchFoundItems(q, cat);
    assert.equal(res.ok, expOk, `${label}: expected ok=${expOk}`);
    if (expOk) {
      assert.equal(res.totalMatches, expCount, `${label}: expected totalMatches=${expCount}, got ${res.totalMatches}`);
    }
  }

  // Token deduplication produces identical results
  const single = searchFoundItems("leather", "all");
  const repeated = searchFoundItems("leather leather", "all");
  assert.deepEqual(repeated.matches, single.matches);

  // queryEcho omits empty query and "all" category
  const browseAll = searchFoundItems("", "all");
  assert.deepEqual(browseAll.queryEcho, {});
  const filtered = searchFoundItems("scarf", "accessories");
  assert.deepEqual(filtered.queryEcho, { query: "scarf", category: "accessories" });
});

test("HotelDeskStore validates without mutating and handles simulated claims, status lookups, and lost reports", () => {
  const store = new HotelDeskStore();

  // Read-only validation does not mutate store
  const validReport = {
    category: "electronics",
    description: "Matte black wireless earbuds in charging case",
    location: "Grand Lobby",
    date: "2026-12-15",
  };
  assert.equal(store.validateLostReport(validReport).ok, true);
  assert.equal(store.validateLostReport({ ...validReport, description: "short" }).ok, false);
  assert.equal(store.validateLostReport({ ...validReport, date: "2026-02-30" }).ok, false);
  assert.equal(store.validateLostReport({ ...validReport, category: "unknown" }).ok, false);

  assert.equal(
    store.validateClaimRequest({ itemId: "HOT-2026-0304", descriptionNote: "Navy silk scarf with gold hem left in lobby" }).ok,
    true
  );
  assert.equal(
    store.validateClaimRequest({ itemId: "HOT-9999-0000", descriptionNote: "Navy silk scarf with gold hem left in lobby" }).ok,
    false
  );
  assert.equal(store.reports.size, 0);
  assert.equal(store.claims.size, 0);

  // Simulated claim submission remains pending manual hotel verification
  const claimRes = store.submitClaimRequest({
    itemId: "HOT-2026-0304",
    descriptionNote: "Navy silk scarf with gold hem left in lobby lounge",
  });
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.claim.claimRef, "CLM-HBV-2001");
  assert.equal(claimRes.claim.status, "pending_hotel_verification");
  assert.equal(claimRes.claim.isSimulatedDemo, true);

  // Status lookup for both claim reference and item reference
  const claimStatus = store.checkClaimStatus("CLM-HBV-2001");
  assert.equal(claimStatus.ok, true);
  assert.equal(claimStatus.kind, "claim");
  assert.equal(claimStatus.stage, 2);

  const itemStatus = store.checkClaimStatus("HOT-2026-0312");
  assert.equal(itemStatus.ok, true);
  assert.equal(itemStatus.kind, "item");
  assert.equal(itemStatus.stage, 1);

  assert.equal(store.checkClaimStatus("UNKNOWN-999").ok, false);

  // Simulated lost report logs in memory and returns potential matches
  const reportRes = store.submitLostReport(validReport);
  assert.equal(reportRes.ok, true);
  assert.equal(reportRes.report.reportRef, "RPT-HBV-6001");
  assert.equal(reportRes.report.isSimulatedDemo, true);
  assert.equal(reportRes.potentialMatches.length, 1);
  assert.equal(reportRes.potentialMatches[0].id, "HOT-2026-0322");
  assert.equal(store.reports.size, 1);
});

test("Tier 2 intelligent fuzzy matching handles hotel synonyms, function-based clues, conflicting attributes, and rejects unrelated items", () => {
  // Synonyms
  const timepiece = searchFoundItems("silver timepiece", "all");
  assert.equal(timepiece.matchMode, "partial");
  assert.equal(timepiece.matches[0].id, "HOT-2026-0312");

  const earphones = searchFoundItems("wireless earphones", "all");
  assert.equal(earphones.matches[0].id, "HOT-2026-0322");

  const folder = searchFoundItems("conference folder", "all");
  assert.equal(folder.matches[0].id, "HOT-2026-0318");

  const shawl = searchFoundItems("dark blue shawl", "all");
  assert.equal(shawl.matches[0].id, "HOT-2026-0304");

  // Function-based description
  const phoneCharge = searchFoundItems("device to charge my phone", "all");
  assert.equal(phoneCharge.matches[0].id, "HOT-2026-0309");

  // Conflicting extra attributes (previously returned 0!)
  const earbudsSticker = searchFoundItems("black wireless earbuds with white charging case and blue sticker", "all");
  assert.equal(earbudsSticker.ok, true);
  assert.equal(earbudsSticker.matches[0].id, "HOT-2026-0322");

  // Approximate color + synonym
  const beigeBag = searchFoundItems("beige handbag", "all");
  assert.equal(beigeBag.matches[0].id, "HOT-2026-0315");

  // Unrelated items & pure colors strictly rejected
  assert.equal(searchFoundItems("green umbrella", "all").totalMatches, 0);
  assert.equal(searchFoundItems("car keys", "all").totalMatches, 0);
  assert.equal(searchFoundItems("purple surfboard", "all").totalMatches, 0);
  assert.equal(searchFoundItems("red", "all").totalMatches, 0);
});

test("P2 bounded typo tolerance: handles hotel typos in Tier 2 while protecting short words, floor numbers, IDs, and rejecting unrelated typos", () => {
  // Single-char deletion, transposition, multiple typos in one natural sentence (direct search without LLM)
  const erbuds = searchFoundItems("wireles erbuds in blcak case", "all");
  assert.equal(erbuds.matchMode, "partial");
  assert.equal(erbuds.matches[0].id, "HOT-2026-0322");

  const scraf = searchFoundItems("navy silk scraf", "all");
  assert.equal(scraf.matchMode, "partial");
  assert.equal(scraf.matches[0].id, "HOT-2026-0304");

  const chargre = searchFoundItems("usb-c chargre", "all");
  assert.equal(chargre.matchMode, "partial");
  assert.equal(chargre.matches[0].id, "HOT-2026-0309");

  const wacth = searchFoundItems("sliver wacth", "all");
  assert.equal(wacth.matchMode, "partial");
  assert.equal(wacth.matches[0].id, "HOT-2026-0312");

  // Short-word & numeric/ID protection
  assert.equal(searchFoundItems("bed", "all").totalMatches, 0);
  assert.equal(searchFoundItems("Floor 2", "all").totalMatches, 0);
  assert.equal(searchFoundItems("HOT-2026-0305", "all").totalMatches, 0);

  // Unrelated misspelled items strictly rejected
  assert.equal(searchFoundItems("umbrela", "all").totalMatches, 0);
  assert.equal(searchFoundItems("surfborad", "all").totalMatches, 0);
});
