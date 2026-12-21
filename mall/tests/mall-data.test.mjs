import test from "node:test";
import assert from "node:assert/strict";

import {
  categoryLabel,
  getAllFoundItems,
  getDeskInfo,
  MallDeskStore,
  searchFoundItems,
  VALID_CATEGORIES,
} from "../js/mall-data.js";

test("DESK_INFO returns canonical fictional Mall metadata and claimBaseUrl", () => {
  const desk = getDeskInfo();
  assert.equal(desk.partnerId, "mall");
  assert.equal(desk.name, "Westgate Galleria Mall (Demo)");
  assert.equal(desk.shortName, "Westgate Galleria");
  assert.equal(desk.claimBaseUrl, "http://127.0.0.1:8085/#track-claim");
  assert.equal(desk.isDemo, true);
  assert.equal(desk.areas.length, 6);

  // Returning a defensive copy prevents external mutation
  desk.areas.push("Injected");
  assert.equal(getDeskInfo().areas.length, 6);
});

test("inventory has six unique MALL-2026- records covering all four categories and six mall recovery locations without PII", () => {
  const items = getAllFoundItems();
  assert.equal(items.length, 6);
  assert.equal(new Set(items.map((i) => i.id)).size, 6);

  const categoriesSeen = new Set();
  const combinedLocations = items.map((i) => i.location.toLowerCase()).join(" | ");

  for (const item of items) {
    assert.ok(item.id.startsWith("MALL-2026-"), `Expected MALL-2026- prefix, got ${item.id}`);
    assert.ok(VALID_CATEGORIES.includes(item.category), `Invalid category: ${item.category}`);
    assert.equal(item.categoryLabel, categoryLabel(item.category));
    assert.equal(item.claimUrl, `http://127.0.0.1:8085/#track-claim?ref=${item.id}`);
    assert.equal(item.verificationRequired, true);
    assert.equal(item.status, "held_at_desk");
    assert.equal("characteristics" in item, false);
    assert.equal("serialNumber" in item, false);
    assert.equal("shopperName" in item, false);
    assert.equal("receiptNumber" in item, false);
    assert.equal("loyaltyId" in item, false);
    categoriesSeen.add(item.category);
  }

  for (const cat of VALID_CATEGORIES) {
    assert.ok(categoriesSeen.has(cat), `Expected at least one item in category ${cat}`);
  }

  assert.match(combinedLocations, /food court/);
  assert.match(combinedLocations, /cinema lobby/);
  assert.match(combinedLocations, /parking deck/);
  assert.match(combinedLocations, /escalator landing/);
  assert.match(combinedLocations, /guest services/);
  assert.match(combinedLocations, /retail corridor/);
});

test("searchFoundItems handles regression queries, strict AND matching, hyphens, plurals, and numeric tokens", () => {
  const cases = [
    ["Empty query", "", "all", true, 6],
    ["Undefined query", undefined, "all", true, 6],
    ["Undefined category", "zippered", undefined, true, 2],
    ["Null query", null, "all", false, undefined],
    ["Null category", "wallet", null, false, undefined],
    ["Non-string query", 123, "all", false, undefined],
    ["Invalid category", "wallet", "invalid", false, undefined],
    ["Excessively long query", "a".repeat(201), "all", false, undefined],
    ["Case insensitive", "COGNAC LEATHER ZIP WALLET", "all", true, 1],
    ["Single word: atrium", "atrium", "all", true, 2],
    ["Combined filter: atrium + accessories", "atrium", "accessories", true, 1],
    ["Combined filter: atrium + documents", "atrium", "documents", true, 1],
    ["Numeric/alphanumeric token: Level P2", "Level P2", "all", true, 1],
    ["Numeric token: Level 2", "Level 2", "all", true, 1],
    ["Alphanumeric token: A5", "A5", "all", true, 1],
    ["Hyphenated: zip-around", "zip-around", "all", true, 1],
    ["Hyphenated: over-ear", "over-ear", "all", true, 1],
    ["Space-separated: over ear", "over ear", "all", true, 1],
    ["Hyphenated: slate-blue", "slate-blue", "all", true, 1],
    ["Plural: wallets", "wallets", "all", true, 1],
    ["Plural: umbrellas", "umbrellas", "all", true, 1],
    ["Plural: totes", "totes", "all", true, 1],
    ["Singular prefix: earbud", "earbud", "all", true, 1],
    ["Area search: food court", "food court", "all", true, 1],
    ["Area search: cinema lobby", "cinema lobby", "all", true, 1],
    ["Area search: retail corridor", "retail corridor", "all", true, 1],
    ["Conflicting color still retrieves plausible core object (Tier 2)", "black leather wallet", "all", true, 1],
    ["Conservative short token avoids substring false positive", "red", "all", true, 0],
    ["No match", "purple skateboard", "all", true, 0],
    ["Exact ID lookup", "MALL-2026-0618", "all", true, 1],
  ];

  for (const [label, q, cat, expOk, expCount] of cases) {
    const res = searchFoundItems(q, cat);
    assert.equal(res.ok, expOk, `${label}: expected ok=${expOk}`);
    if (expOk) {
      assert.equal(res.totalMatches, expCount, `${label}: expected totalMatches=${expCount}, got ${res.totalMatches}`);
    }
  }

  // Token deduplication produces identical results
  const single = searchFoundItems("atrium", "all");
  const repeated = searchFoundItems("atrium atrium", "all");
  assert.deepEqual(repeated.matches, single.matches);

  // queryEcho omits empty query and "all" category
  const browseAll = searchFoundItems("", "all");
  assert.deepEqual(browseAll.queryEcho, {});
  const filtered = searchFoundItems("wallet", "accessories");
  assert.deepEqual(filtered.queryEcho, { query: "wallet", category: "accessories" });
});

test("Tier 2 intelligent matching handles mall synonyms, colour families, conflicting attributes, and rejects unrelated items", () => {
  // Synonyms & colour families
  const billfold = searchFoundItems("brown billfold", "all");
  assert.equal(billfold.matchMode, "partial");
  assert.equal(billfold.matches[0].id, "MALL-2026-0601");

  const earphones = searchFoundItems("pearl earphones", "all");
  assert.equal(earphones.matches[0].id, "MALL-2026-0605");

  const shopper = searchFoundItems("olive handbag", "all");
  assert.equal(shopper.matches[0].id, "MALL-2026-0609");

  const brolly = searchFoundItems("dark blue brolly", "all");
  assert.equal(brolly.matches[0].id, "MALL-2026-0614");

  const binder = searchFoundItems("grey warranty binder", "all");
  assert.equal(binder.matches[0].id, "MALL-2026-0618");

  const headset = searchFoundItems("beige music headset", "all");
  assert.equal(headset.matches[0].id, "MALL-2026-0622");

  // Conflicting extra attributes still retrieve core object
  const conflictingEarbuds = searchFoundItems("black wireless earbuds with red keychain and sticker", "all");
  assert.equal(conflictingEarbuds.ok, true);
  assert.equal(conflictingEarbuds.matches[0].id, "MALL-2026-0605");

  // Context-only queries return 0 matches while direct browse-all stays intact
  assert.equal(searchFoundItems("left something at the mall yesterday", "all").totalMatches, 0);
  assert.equal(searchFoundItems("shopping at westgate galleria last night", "all").totalMatches, 0);
  assert.equal(searchFoundItems("", "all").totalMatches, 6);

  // Unrelated items & pure unmatched colors strictly rejected
  assert.equal(searchFoundItems("silver wristwatch", "all").totalMatches, 0);
  assert.equal(searchFoundItems("car keys", "all").totalMatches, 0);
  assert.equal(searchFoundItems("purple", "all").totalMatches, 0);
});

test("Bounded typo tolerance handles mall spelling mistakes in Tier 2 while protecting short words, digits, IDs, and rejecting unrelated typos", () => {
  const wallett = searchFoundItems("cognac lether wallett", "all");
  assert.equal(wallett.matchMode, "partial");
  assert.equal(wallett.matches[0].id, "MALL-2026-0601");

  const erbuds = searchFoundItems("whtie wireles erbuds", "all");
  assert.equal(erbuds.matchMode, "partial");
  assert.equal(erbuds.matches[0].id, "MALL-2026-0605");

  const umbrela = searchFoundItems("navy umbrela", "all");
  assert.equal(umbrela.matchMode, "partial");
  assert.equal(umbrela.matches[0].id, "MALL-2026-0614");

  const fodler = searchFoundItems("zipered fodler", "all");
  assert.equal(fodler.matchMode, "partial");
  assert.equal(fodler.matches[0].id, "MALL-2026-0618");

  const headphnoes = searchFoundItems("ivory headphnoes", "all");
  assert.equal(headphnoes.matchMode, "partial");
  assert.equal(headphnoes.matches[0].id, "MALL-2026-0622");

  // Exact Tier 1 stays "exact"
  assert.equal(searchFoundItems("cognac leather zip wallet", "all").matchMode, "exact");

  // Short-word & numeric/ID protection
  assert.equal(searchFoundItems("bed", "all").totalMatches, 0);
  assert.equal(searchFoundItems("coat", "all").totalMatches, 0);
  assert.equal(searchFoundItems("Level P9", "all").totalMatches, 0);
  assert.equal(searchFoundItems("MALL-2026-0602", "all").totalMatches, 0);

  // Unrelated misspelled items strictly rejected
  assert.equal(searchFoundItems("surfborad", "all").totalMatches, 0);
  assert.equal(searchFoundItems("passprot", "all").totalMatches, 0);
});

test("Lossless partner output preserves original verbatim item fields without inventing attributes", () => {
  const res = searchFoundItems("MALL-2026-0601", "all");
  assert.equal(res.ok, true);
  assert.equal(res.matches.length, 1);
  const item = res.matches[0];
  assert.equal(item.id, "MALL-2026-0601");
  assert.equal(item.title, "Cognac leather zip wallet");
  assert.equal(
    item.description,
    "Smooth tan-brown leather zip-around wallet with gold-tone hardware and side wrist loop, recovered near mezzanine café tables."
  );
  assert.equal(item.location, "Food Court · North Mezzanine Seating");
  assert.equal(item.dateFound, "2026-12-12");
  assert.equal(item.claimUrl, "http://127.0.0.1:8085/#track-claim?ref=MALL-2026-0601");
  assert.equal("brand" in item, false);
  assert.equal("serialNumber" in item, false);
});

test("MallDeskStore validates without mutating, handles claims/status/reports, and isolates sessions", () => {
  const storeA = new MallDeskStore();
  const storeB = new MallDeskStore();

  const validReport = {
    category: "electronics",
    description: "White true-wireless earbuds in glossy pearl charging case",
    location: "Westgate Cinema Lobby",
    date: "2026-12-13",
  };
  assert.equal(storeA.validateLostReport(validReport).ok, true);
  assert.equal(storeA.validateLostReport({ ...validReport, description: "short" }).ok, false);
  assert.equal(storeA.validateLostReport({ ...validReport, date: "2026-02-30" }).ok, false);
  assert.equal(storeA.validateLostReport({ ...validReport, category: "unknown" }).ok, false);

  assert.equal(
    storeA.validateClaimRequest({ itemId: "MALL-2026-0601", descriptionNote: "Cognac zip-around wallet left in food court" }).ok,
    true
  );
  assert.equal(
    storeA.validateClaimRequest({ itemId: "MALL-9999-0000", descriptionNote: "Cognac zip-around wallet left in food court" }).ok,
    false
  );
  assert.equal(storeA.reports.size, 0);
  assert.equal(storeA.claims.size, 0);

  // Simulated claim submission always remains pending manual mall verification
  const claimRes = storeA.submitClaimRequest({
    itemId: "MALL-2026-0601",
    descriptionNote: "Cognac leather zip wallet with gold hardware left near cafe tables",
  });
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.claim.claimRef, "CLM-WGM-4001");
  assert.equal(claimRes.claim.status, "pending_mall_verification");
  assert.equal(claimRes.claim.isSimulatedDemo, true);

  // Status lookup for both claim reference and item reference
  const claimStatus = storeA.checkClaimStatus("CLM-WGM-4001");
  assert.equal(claimStatus.ok, true);
  assert.equal(claimStatus.kind, "claim");
  assert.equal(claimStatus.stage, 2);

  const itemStatus = storeA.checkClaimStatus("MALL-2026-0609");
  assert.equal(itemStatus.ok, true);
  assert.equal(itemStatus.kind, "item");
  assert.equal(itemStatus.stage, 1);

  assert.equal(storeA.checkClaimStatus("UNKNOWN-999").ok, false);

  // Simulated lost report logs in memory and returns potential matches
  const reportRes = storeA.submitLostReport(validReport);
  assert.equal(reportRes.ok, true);
  assert.equal(reportRes.report.reportRef, "RPT-WGM-8001");
  assert.equal(reportRes.report.isSimulatedDemo, true);
  assert.equal(reportRes.potentialMatches.length, 1);
  assert.equal(reportRes.potentialMatches[0].id, "MALL-2026-0605");
  assert.equal(storeA.reports.size, 1);

  // Separate store instance has zero leakage from storeA
  assert.equal(storeB.claims.size, 0);
  assert.equal(storeB.reports.size, 0);
  assert.equal(storeB.checkClaimStatus("CLM-WGM-4001").ok, false);

  // Reset clears claims and reports cleanly
  storeA.reset();
  assert.equal(storeA.claims.size, 0);
  assert.equal(storeA.reports.size, 0);
  assert.equal(storeA.checkClaimStatus("CLM-WGM-4001").ok, false);
});
