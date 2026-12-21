import test from "node:test";
import assert from "node:assert/strict";

import {
  categoryLabel,
  getAllFoundItems,
  getDeskInfo,
  searchFoundItems,
  TaxiDeskStore,
  VALID_CATEGORIES,
} from "../js/taxi-data.js";

test("DESK_INFO returns canonical fictional Taxi metadata and claimBaseUrl", () => {
  const desk = getDeskInfo();
  assert.equal(desk.partnerId, "taxi");
  assert.equal(desk.name, "MetroCab Co-op (Demo)");
  assert.equal(desk.shortName, "MetroCab Co-op");
  assert.equal(desk.claimBaseUrl, "http://127.0.0.1:8084/#track-claim");
  assert.equal(desk.isDemo, true);
  assert.equal(desk.areas.length, 5);

  // Returning a defensive copy prevents external mutation
  desk.areas.push("Injected");
  assert.equal(getDeskInfo().areas.length, 5);
});

test("inventory has six unique TAX-2026- records covering all four categories and taxi recovery locations without PII", () => {
  const items = getAllFoundItems();
  assert.equal(items.length, 6);
  assert.equal(new Set(items.map((i) => i.id)).size, 6);

  const categoriesSeen = new Set();
  const combinedLocations = items.map((i) => i.location.toLowerCase()).join(" | ");

  for (const item of items) {
    assert.ok(item.id.startsWith("TAX-2026-"), `Expected TAX-2026- prefix, got ${item.id}`);
    assert.ok(VALID_CATEGORIES.includes(item.category), `Invalid category: ${item.category}`);
    assert.equal(item.categoryLabel, categoryLabel(item.category));
    assert.equal(item.claimUrl, `http://127.0.0.1:8084/#track-claim?ref=${item.id}`);
    assert.equal(item.verificationRequired, true);
    assert.equal(item.status, "held_at_desk");
    assert.equal("characteristics" in item, false);
    assert.equal("serialNumber" in item, false);
    assert.equal("passengerName" in item, false);
    assert.equal("driverId" in item, false);
    assert.equal("licensePlate" in item, false);
    categoriesSeen.add(item.category);
  }

  for (const cat of VALID_CATEGORIES) {
    assert.ok(categoriesSeen.has(cat), `Expected at least one item in category ${cat}`);
  }

  assert.match(combinedLocations, /footwell/);
  assert.match(combinedLocations, /backseat/);
  assert.match(combinedLocations, /trunk/);
  assert.match(combinedLocations, /harborfront/);
  assert.match(combinedLocations, /seat-back pocket/);
  assert.match(combinedLocations, /midtown/);
});

test("searchFoundItems handles regression queries, strict AND matching, hyphens, plurals, and numeric tokens", () => {
  const cases = [
    ["Empty query", "", "all", true, 6],
    ["Undefined query", undefined, "all", true, 6],
    ["Undefined category", "leather", undefined, true, 2],
    ["Null query", null, "all", false, undefined],
    ["Null category", "umbrella", null, false, undefined],
    ["Non-string query", 123, "all", false, undefined],
    ["Invalid category", "umbrella", "invalid", false, undefined],
    ["Excessively long query", "a".repeat(201), "all", false, undefined],
    ["Case insensitive", "YELLOW FOLDING UMBRELLA", "all", true, 1],
    ["Single word: backseat", "backseat", "all", true, 2],
    ["Combined filter: backseat + electronics", "backseat", "electronics", true, 2],
    ["Combined filter: rear + bags", "rear", "bags", true, 1],
    ["Numeric token: 10 inch", "10 inch", "all", true, 1],
    ["Hyphenated: USB-C", "USB-C", "all", true, 1],
    ["Space-separated: usb c", "usb c", "all", true, 1],
    ["Hyphenated: e-reader", "e-reader", "all", true, 1],
    ["Hyphenated: seat-back pocket", "seat-back pocket", "all", true, 1],
    ["Hyphenated: synthetic-leather", "synthetic-leather", "all", true, 1],
    ["Plural: umbrellas", "umbrellas", "all", true, 1],
    ["Plural: folders", "folders", "all", true, 1],
    ["Plural: tablets", "tablets", "all", true, 1],
    ["Singular prefix: messenger", "messenger", "all", true, 1],
    ["Area search: downtown financial loop", "downtown financial loop", "all", true, 1],
    ["Area search: central rail station", "central rail station", "all", true, 1],
    ["Area search: civic center", "civic center", "all", true, 1],
    ["Conflicting color still retrieves plausible core object (Tier 2)", "blue leather umbrella", "all", true, 1],
    ["Conservative short token avoids substring false positive", "red", "all", true, 1],
    ["No match", "purple skateboard", "all", true, 0],
    ["Exact ID lookup", "TAX-2026-0515", "all", true, 1],
  ];

  for (const [label, q, cat, expOk, expCount] of cases) {
    const res = searchFoundItems(q, cat);
    assert.equal(res.ok, expOk, `${label}: expected ok=${expOk}`);
    if (expOk) {
      assert.equal(res.totalMatches, expCount, `${label}: expected totalMatches=${expCount}, got ${res.totalMatches}`);
    }
  }

  // Token deduplication produces identical results
  const single = searchFoundItems("backseat", "all");
  const repeated = searchFoundItems("backseat backseat", "all");
  assert.deepEqual(repeated.matches, single.matches);

  // queryEcho omits empty query and "all" category
  const browseAll = searchFoundItems("", "all");
  assert.deepEqual(browseAll.queryEcho, {});
  const filtered = searchFoundItems("umbrella", "accessories");
  assert.deepEqual(filtered.queryEcho, { query: "umbrella", category: "accessories" });
});

test("Tier 2 intelligent fuzzy matching handles taxi synonyms, function-based clues, conflicting attributes, and rejects unrelated items", () => {
  // Synonyms
  const brolly = searchFoundItems("yellow brolly", "all");
  assert.equal(brolly.matchMode, "partial");
  assert.equal(brolly.matches[0].id, "TAX-2026-0501");

  const batteryPack = searchFoundItems("grey battery pack", "all");
  assert.equal(batteryPack.matches[0].id, "TAX-2026-0504");

  const briefcase = searchFoundItems("dark commuter briefcase", "all");
  assert.equal(briefcase.matches[0].id, "TAX-2026-0508");

  const keychain = searchFoundItems("brown leather keychain", "all");
  assert.equal(keychain.matches[0].id, "TAX-2026-0512");

  const binder = searchFoundItems("maroon conference binder", "all");
  assert.equal(binder.matches[0].id, "TAX-2026-0515");

  const kindle = searchFoundItems("black kindle in blue cover", "all");
  assert.equal(kindle.matches[0].id, "TAX-2026-0519");

  // Function-based description
  const rainShield = searchFoundItems("folding rain parasol", "all");
  assert.equal(rainShield.matches[0].id, "TAX-2026-0501");

  // Conflicting extra attributes still retrieve core object
  const conflictingTablet = searchFoundItems("black tablet with pink sticker and silver stylus", "all");
  assert.equal(conflictingTablet.ok, true);
  assert.equal(conflictingTablet.matches[0].id, "TAX-2026-0519");

  // Context-only queries return 0 matches while direct browse-all stays intact
  assert.equal(searchFoundItems("left something in a cab yesterday", "all").totalMatches, 0);
  assert.equal(searchFoundItems("taxi yesterday 2026-12-18", "all").totalMatches, 0);
  assert.equal(searchFoundItems("", "all").totalMatches, 6);

  // Unrelated items & pure unmatched colors strictly rejected
  assert.equal(searchFoundItems("green surfboard", "all").totalMatches, 0);
  assert.equal(searchFoundItems("silver wristwatch", "all").totalMatches, 0);
  assert.equal(searchFoundItems("purple", "all").totalMatches, 0);
});

test("Bounded typo tolerance handles taxi typos in Tier 2 while protecting short words, digits, IDs, and rejecting unrelated typos", () => {
  const umbrela = searchFoundItems("yelow umbrela", "all");
  assert.equal(umbrela.matchMode, "partial");
  assert.equal(umbrela.matches[0].id, "TAX-2026-0501");

  const chargre = searchFoundItems("portble chargre", "all");
  assert.equal(chargre.matchMode, "partial");
  assert.equal(chargre.matches[0].id, "TAX-2026-0504");

  const messneger = searchFoundItems("charcaol messneger", "all");
  assert.equal(messneger.matchMode, "partial");
  assert.equal(messneger.matches[0].id, "TAX-2026-0508");

  const keyrnig = searchFoundItems("lether keyrnig", "all");
  assert.equal(keyrnig.matchMode, "partial");
  assert.equal(keyrnig.matches[0].id, "TAX-2026-0512");

  const fodler = searchFoundItems("burgndy fodler", "all");
  assert.equal(fodler.matchMode, "partial");
  assert.equal(fodler.matches[0].id, "TAX-2026-0515");

  const tabelt = searchFoundItems("blcak tabelt", "all");
  assert.equal(tabelt.matchMode, "partial");
  assert.equal(tabelt.matches[0].id, "TAX-2026-0519");

  // Exact Tier 1 stays "exact"
  assert.equal(searchFoundItems("yellow compact folding umbrella", "all").matchMode, "exact");

  // Short-word & numeric/ID protection
  assert.equal(searchFoundItems("bed", "all").totalMatches, 0);
  assert.equal(searchFoundItems("coat", "all").totalMatches, 0);
  assert.equal(searchFoundItems("12-inch", "all").totalMatches, 0);
  assert.equal(searchFoundItems("TAX-2026-0502", "all").totalMatches, 0);

  // Unrelated misspelled items strictly rejected
  assert.equal(searchFoundItems("surfborad", "all").totalMatches, 0);
  assert.equal(searchFoundItems("passprot", "all").totalMatches, 0);
});

test("Lossless partner output preserves original verbatim item fields without inventing attributes", () => {
  const res = searchFoundItems("TAX-2026-0501", "all");
  assert.equal(res.ok, true);
  assert.equal(res.matches.length, 1);
  const item = res.matches[0];
  assert.equal(item.id, "TAX-2026-0501");
  assert.equal(item.title, "Yellow compact folding umbrella");
  assert.equal(
    item.description,
    "Bright yellow windproof folding umbrella with a matte black rubberized handle and wrist strap, recovered from the rear passenger footwell."
  );
  assert.equal(item.location, "Airport Express Corridor · Rear Footwell");
  assert.equal(item.dateFound, "2026-12-12");
  assert.equal(item.claimUrl, "http://127.0.0.1:8084/#track-claim?ref=TAX-2026-0501");
  assert.equal("brand" in item, false);
  assert.equal("serialNumber" in item, false);
});

test("TaxiDeskStore validates without mutating, handles claims/status/reports, and isolates sessions", () => {
  const storeA = new TaxiDeskStore();
  const storeB = new TaxiDeskStore();

  const validReport = {
    category: "electronics",
    description: "Matte black 10-inch e-reader tablet inside a teal folio cover",
    location: "Midtown Hotel Zone backseat",
    date: "2026-12-15",
  };
  assert.equal(storeA.validateLostReport(validReport).ok, true);
  assert.equal(storeA.validateLostReport({ ...validReport, description: "short" }).ok, false);
  assert.equal(storeA.validateLostReport({ ...validReport, date: "2026-02-30" }).ok, false);
  assert.equal(storeA.validateLostReport({ ...validReport, category: "unknown" }).ok, false);

  assert.equal(
    storeA.validateClaimRequest({ itemId: "TAX-2026-0501", descriptionNote: "Yellow folding umbrella left on rear floor" }).ok,
    true
  );
  assert.equal(
    storeA.validateClaimRequest({ itemId: "TAX-9999-0000", descriptionNote: "Yellow folding umbrella left on rear floor" }).ok,
    false
  );
  assert.equal(storeA.reports.size, 0);
  assert.equal(storeA.claims.size, 0);

  // Simulated claim submission remains pending manual dispatch verification
  const claimRes = storeA.submitClaimRequest({
    itemId: "TAX-2026-0501",
    descriptionNote: "Yellow folding umbrella with matte black handle left in footwell",
  });
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.claim.claimRef, "CLM-MTC-3001");
  assert.equal(claimRes.claim.status, "pending_dispatch_verification");
  assert.equal(claimRes.claim.isSimulatedDemo, true);

  // Status lookup for both claim reference and item reference
  const claimStatus = storeA.checkClaimStatus("CLM-MTC-3001");
  assert.equal(claimStatus.ok, true);
  assert.equal(claimStatus.kind, "claim");
  assert.equal(claimStatus.stage, 2);

  const itemStatus = storeA.checkClaimStatus("TAX-2026-0508");
  assert.equal(itemStatus.ok, true);
  assert.equal(itemStatus.kind, "item");
  assert.equal(itemStatus.stage, 1);

  assert.equal(storeA.checkClaimStatus("UNKNOWN-999").ok, false);

  // Simulated lost report logs in memory and returns potential matches
  const reportRes = storeA.submitLostReport(validReport);
  assert.equal(reportRes.ok, true);
  assert.equal(reportRes.report.reportRef, "RPT-MTC-7001");
  assert.equal(reportRes.report.isSimulatedDemo, true);
  assert.equal(reportRes.potentialMatches.length, 1);
  assert.equal(reportRes.potentialMatches[0].id, "TAX-2026-0519");
  assert.equal(storeA.reports.size, 1);

  // Separate store instance has zero leakage from storeA
  assert.equal(storeB.claims.size, 0);
  assert.equal(storeB.reports.size, 0);
  assert.equal(storeB.checkClaimStatus("CLM-MTC-3001").ok, false);

  // Reset clears claims and reports cleanly
  storeA.reset();
  assert.equal(storeA.claims.size, 0);
  assert.equal(storeA.reports.size, 0);
  assert.equal(storeA.checkClaimStatus("CLM-MTC-3001").ok, false);
});
