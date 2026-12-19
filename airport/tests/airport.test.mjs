import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ActionRegistry } from "../runtime/actions.js";
import { parseHocon } from "../runtime/hocon.js";
import {
  AirportDeskStore,
  getAllFoundItems,
  getDeskInfo,
  searchFoundItems,
  VALID_CATEGORIES,
} from "../js/airport-data.js";
import { AirportPage } from "../js/airport-page.js";
import { App } from "../js/app.js";
import { registerActions as registerSiteActions } from "../site-actions.js";
import { registerActions as registerBridgeActions } from "../bridge/bridge-actions.js";
import { AssistantMount } from "../site.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_SCOPE = { base: "http://127.0.0.1:8082", network: "airport_lost_found" };

function buildSiteRegistry() {
  const registry = new ActionRegistry();
  registerSiteActions({ register: (def) => registry.register(SITE_SCOPE, def) });
  return registry;
}

function buildBridgeRegistry() {
  const registry = new ActionRegistry();
  registerBridgeActions({ register: (def) => registry.register(SITE_SCOPE, def) });
  return registry;
}

test("searchFoundItems passes all 27 regression and edge-case queries", () => {
  const cases = [
    ["Empty query", "", "all", true, 6],
    ["Undefined query", undefined, "all", true, 6],
    ["Undefined category", "wallet", undefined, true, 2],
    ["Null query", null, "all", false, undefined],
    ["Null category", "wallet", null, false, undefined],
    ["Case insensitive", "WIRELESS HEADPHONES", "all", true, 1],
    ["Single word", "wallet", "all", true, 2],
    ["Multi-word", "black leather wallet", "all", true, 1],
    ["Numeric token", "Terminal 3", "all", true, 2],
    ["Combined filter (bags)", "Terminal 3", "bags", true, 1],
    ["Combined filter (accessories)", "Terminal 3", "accessories", true, 1],
    ["No match", "red umbrella", "all", true, 0],
    ["Short token", "red", "all", true, 0],
    ["Location search", "Terminal 1", "all", true, 2],
    ["Description search", "noise-cancelling headphones", "all", true, 1],
    ["Invalid category", "wallet", "invalid", false, undefined],
    ["Excessively long query", "a".repeat(201), "all", false, undefined],
    ["Hyphenated: over-ear", "over-ear", "all", true, 1],
    ["Space-separated: over ear", "over ear", "all", true, 1],
    ["Hyphenated: 13-inch", "13-inch", "all", true, 1],
    ["Space-separated: 13 inch", "13 inch", "all", true, 1],
    ["Plural: wallets", "wallets", "all", true, 2],
    ["Plural: backpacks", "backpacks", "all", true, 1],
    ["Plural: laptops", "laptops", "all", true, 1],
    ["Singular: headphone", "headphone", "all", true, 1],
    ["Repeated terms: wallet wallet", "wallet wallet", "all", true, 2],
    ["Exact ID: AIR-2026-0429", "AIR-2026-0429", "all", true, 1],
  ];

  for (const [label, q, cat, expOk, expCount] of cases) {
    const res = searchFoundItems(q, cat);
    assert.equal(res.ok, expOk, `${label}: expected ok=${expOk}`);
    if (expOk) {
      assert.equal(res.totalMatches, expCount, `${label}: expected count=${expCount}`);
    }
  }

  // Verify token deduplication produces identical matches
  const single = searchFoundItems("wallet", "all");
  const repeated = searchFoundItems("wallet wallet", "all");
  assert.deepEqual(repeated.matches, single.matches);
});

test("inventory records are fictional, unique, valid, and free of sensitive identifiers", () => {
  const items = getAllFoundItems();
  assert.equal(items.length, 6);
  assert.equal(new Set(items.map((i) => i.id)).size, 6);
  for (const item of items) {
    assert.ok(VALID_CATEGORIES.includes(item.category));
    assert.ok(item.claimUrl.startsWith("http://127.0.0.1:8082/#track-claim?ref="));
    assert.equal(item.verificationRequired, true);
    assert.equal("serialNumber" in item, false);
    assert.equal("passportNumber" in item, false);
  }
  assert.equal(getDeskInfo().isDemo, true);
});

test("validation helpers validate without mutating in-memory store", () => {
  const store = new AirportDeskStore();
  const page = new AirportPage(null, store);

  const valid = {
    category: "accessories",
    description: "Black leather wallet lost near Gate B14",
    location: "Terminal 2, Gate B14",
    date: "2026-12-12",
  };
  assert.equal(page.checkLostReport(valid).ok, true);
  assert.equal(page.checkLostReport({ ...valid, description: "short" }).ok, false);
  assert.equal(page.checkLostReport({ ...valid, date: "2026-02-30" }).ok, false);
  assert.equal(page.checkLostReport({ ...valid, category: "unknown" }).ok, false);

  assert.equal(
    page.checkClaimRequest({ itemId: "AIR-2026-0412", descriptionNote: "Black leather wallet near Gate B14" }).ok,
    true
  );
  assert.equal(
    page.checkClaimRequest({ itemId: "AIR-9999-0000", descriptionNote: "Black leather wallet near Gate B14" }).ok,
    false
  );

  assert.equal(store.reports.size, 0);
  assert.equal(store.claims.size, 0);
});

test("site-actions.js registers exactly four local-only actions with expected effects", () => {
  const registry = buildSiteRegistry();
  const catalog = registry.catalog(SITE_SCOPE);
  assert.equal(catalog.length, 4);

  const byName = new Map(catalog.map((a) => [a.name, a]));
  assert.deepEqual(
    [...byName.keys()],
    ["get_desk_info", "search_found_items", "check_claim_status", "submit_lost_report"]
  );
  assert.equal(byName.has("submit_claim_request"), false);

  for (const action of catalog) {
    assert.equal(action.availability, "local-only");
  }
  assert.equal(byName.get("get_desk_info").effect, "read");
  assert.equal(byName.get("search_found_items").effect, "read");
  assert.equal(byName.get("check_claim_status").effect, "read");
  assert.equal(byName.get("submit_lost_report").effect, "irreversible");
});

test("bridge-actions.js registers only two read-only actions restricted to exact Coordinator origin", () => {
  const siteRegistry = buildSiteRegistry();
  const bridgeRegistry = buildBridgeRegistry();
  const entries = [...bridgeRegistry.entries.values()];

  assert.equal(entries.length, 2);
  assert.deepEqual(
    entries.map((e) => e.name),
    ["get_desk_info", "search_found_items"]
  );

  for (const entry of entries) {
    assert.equal(entry.effect, "read");
    assert.equal(entry.availability, "bridge");
    assert.deepEqual(entry.callerOrigins, ["http://localhost:8081"]);
    assert.equal(entry.callerOrigins.includes("*"), false);

    // Exact schema parity with local site-actions.js
    const localEntry = [...siteRegistry.entries.values()].find((e) => e.name === entry.name);
    assert.ok(localEntry);
    assert.deepEqual(entry.inputSchema, localEntry.inputSchema);
  }

  // Exact origin filter from runtime/action-transport.js line 202
  const allowedFor = (origin) =>
    entries
      .filter((e) => e.availability !== "local-only" && (e.callerOrigins.includes(origin) || e.callerOrigins.includes("*")))
      .map((e) => e.name);

  assert.deepEqual(allowedFor("http://localhost:8081"), ["get_desk_info", "search_found_items"]);
  assert.deepEqual(allowedFor("http://127.0.0.1:8081"), []);
  assert.deepEqual(allowedFor("http://localhost:8080"), []);
  assert.deepEqual(allowedFor("https://evil.example"), []);
});

test("input schemas reject unexpected properties and invalid formats", () => {
  const registry = buildSiteRegistry();
  const ref = (name) => `${SITE_SCOPE.base}/${SITE_SCOPE.network}#${name}`;

  assert.throws(
    () => registry.prepare({ kind: "action", action: ref("get_desk_info"), arguments: { extra: 1 } }),
    /Unexpected/
  );
  assert.throws(
    () => registry.prepare({ kind: "action", action: ref("search_found_items"), arguments: { category: "invalid" } }),
    /Invalid/
  );
  assert.throws(
    () => registry.prepare({ kind: "action", action: ref("check_claim_status"), arguments: {} }),
    /Missing/
  );
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: ref("submit_lost_report"),
        arguments: {
          category: "bags",
          description: "Olive canvas backpack",
          location: "Terminal 3",
          date: "2026-02-30",
        },
      }),
    /Invalid/
  );
});

test("submit_lost_report confirmation dialog validates before opening and never submits on decline", async () => {
  const store = new AirportDeskStore();
  App.page = new AirportPage(null, store);
  const registry = buildSiteRegistry();
  const reportRef = `${SITE_SCOPE.base}/${SITE_SCOPE.network}#submit_lost_report`;

  // Invalid business input is refused by AssistantMount.dialogContent before any dialog opens
  const invalidContent = AssistantMount.dialogContent({
    action: "submit_lost_report",
    origin: SITE_SCOPE.base,
    effect: "irreversible",
    arguments: {
      category: "bags",
      description: "short",
      location: "Terminal 3",
      date: "2026-12-13",
    },
  });
  assert.ok(invalidContent.refusal);
  assert.equal(store.reports.size, 0);

  // Valid report args
  const validArgs = {
    category: "bags",
    description: "Olive canvas backpack with brass buckles",
    location: "Terminal 3, Baggage Claim",
    date: "2026-12-13",
  };
  const validContent = AssistantMount.dialogContent({
    action: "submit_lost_report",
    origin: SITE_SCOPE.base,
    effect: "irreversible",
    arguments: validArgs,
  });
  assert.equal(validContent.refusal, undefined);
  assert.equal(validContent.confirm, "Submit demo report");
  assert.equal(validContent.details.Category, "bags");

  // Declined confirmation creates zero reports
  const plan = registry.prepare({ kind: "action", action: reportRef, arguments: validArgs });
  const declined = await registry.execute(plan, () => false, "test-decline");
  assert.equal(declined, null);
  assert.equal(store.reports.size, 0);

  // Explicit confirmation creates one simulated in-memory report
  const confirmed = await registry.execute(plan, () => true, "test-confirm");
  assert.equal(confirmed[0].status, "succeeded");
  assert.equal(confirmed[0].result.ok, true);
  assert.equal(confirmed[0].result.report.isSimulatedDemo, true);
  assert.equal(store.reports.size, 1);
});

test("HOCON, manifest, links.json, and generated build artifacts are consistent", () => {
  const hocon = parseHocon(fs.readFileSync(path.join(ROOT, "airport_lost_found.hocon"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-manifest.json"), "utf8"));
  const links = JSON.parse(fs.readFileSync(path.join(ROOT, "links.json"), "utf8"));
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "airport_lost_found.network.json"), "utf8"));
  const agentMcp = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-mcp.json"), "utf8"));
  const wellKnownLink = JSON.parse(fs.readFileSync(path.join(ROOT, ".well-known", "nsdeploy.json"), "utf8"));
  const wellKnownAgent = JSON.parse(fs.readFileSync(path.join(ROOT, ".well-known", "nsdeploy-agent.json"), "utf8"));
  const bridgeManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "bridge", "agent-manifest.json"), "utf8"));

  assert.equal(manifest.networks[0].name, "airport_lost_found");
  assert.equal(manifest.networks[0].front_man, "airport_lost_found_agent");
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.deployment.mode, "static");
  assert.deepEqual(hocon.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.equal(hocon.metadata.description, manifest.networks[0].description);
  assert.ok(Object.hasOwn(links.networks, "airport_lost_found"));

  // Generated artifacts consistency
  assert.equal(network.tools[0].name, "airport_lost_found_agent");
  assert.equal(agentMcp.network, "airport_lost_found");
  assert.equal(wellKnownLink.exports[0].network, "airport_lost_found");
  assert.equal(wellKnownAgent.front_man, "airport_lost_found_agent");
  assert.equal(bridgeManifest.networks[0].name, "airport_lost_found");
  assert.equal(bridgeManifest.actions.module, "./bridge-actions.js");
  assert.equal(fs.existsSync(path.join(ROOT, "bridge", "action-bridge.html")), true);
});

test("Tier 2 intelligent fuzzy matching handles synonyms, function-based clues, conflicting attributes, and rejects unrelated noise", () => {
  // Exact match stays Tier 1
  const exact = searchFoundItems("black leather bifold wallet", "all");
  assert.equal(exact.matchMode, "exact");
  assert.equal(exact.matches[0].id, "AIR-2026-0412");

  // Synonyms
  const specs = searchFoundItems("reading specs", "all");
  assert.equal(specs.ok, true);
  assert.equal(specs.matchMode, "partial");
  assert.equal(specs.matches[0].id, "AIR-2026-0433");

  const rucksack = searchFoundItems("green rucksack", "all");
  assert.equal(rucksack.matches[0].id, "AIR-2026-0421");

  const billfold = searchFoundItems("black billfold", "all");
  assert.equal(billfold.matches[0].id, "AIR-2026-0412");

  // Function-based descriptions
  const boardingCase = searchFoundItems("case for boarding pass", "all");
  assert.equal(boardingCase.matches[0].id, "AIR-2026-0425");

  const musicHeadset = searchFoundItems("music headset", "all");
  assert.equal(musicHeadset.matches[0].id, "AIR-2026-0418");

  // Conflicting extra attributes (previously returned 0!)
  const navyBackpackKeychain = searchFoundItems("navy blue laptop backpack with red keychain", "all");
  assert.equal(navyBackpackKeychain.ok, true);
  assert.ok(navyBackpackKeychain.matches.some((m) => m.id === "AIR-2026-0421"));

  // Unrelated items & pure colors strictly rejected (anti-noise guard)
  assert.equal(searchFoundItems("car keys", "all").totalMatches, 0);
  assert.equal(searchFoundItems("passport", "all").totalMatches, 0);
  assert.equal(searchFoundItems("purple surfboard", "all").totalMatches, 0);
  assert.equal(searchFoundItems("red", "all").totalMatches, 0);
});

test("P1 lossless partner output: Airport returns verbatim item fields without inventing attributes and network enforces structured replies", () => {
  const res = searchFoundItems("AIR-2026-0412", "all");
  assert.equal(res.ok, true);
  assert.equal(res.matches.length, 1);
  const item = res.matches[0];
  assert.equal(item.id, "AIR-2026-0412");
  assert.equal(item.description, "Matte black leather wallet with a metallic clasp, recovered near gate seating.");
  assert.equal(item.claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");
  assert.equal("brand" in item, false);
  assert.equal("serialNumber" in item, false);

  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "airport_lost_found.network.json"), "utf8"));
  assert.match(network.commondefs.replacement_strings.grounding_rules, /exact verbatim tool values—id, category, title, description, location, dateFound, and claimUrl—without paraphrasing/i);
  assert.match(network.commondefs.replacement_strings.grounding_rules, /do NOT run an empty-query browse-all lookup/i);

  // Context-only queries return 0 matches while direct browse-all ("", "all") remains intact
  assert.equal(searchFoundItems("misplaced at airport yesterday", "all").totalMatches, 0);
  assert.equal(searchFoundItems("left something yesterday", "all").totalMatches, 0);
  assert.equal(searchFoundItems("", "all").totalMatches, 6);
});

test("P2 bounded typo tolerance: handles insertions, deletions, transpositions in Tier 2 while protecting short words, digits, IDs, and rejecting unrelated typos", () => {
  // Insertion, transposition, deletion (direct partner search without LLM)
  const wallett = searchFoundItems("blcak lether wallett", "all");
  assert.equal(wallett.matchMode, "partial");
  assert.equal(wallett.matches[0].id, "AIR-2026-0412");

  const lpatop = searchFoundItems("sliver lpatop", "all");
  assert.equal(lpatop.matchMode, "partial");
  assert.equal(lpatop.matches[0].id, "AIR-2026-0429");

  const eyeglases = searchFoundItems("eyeglases", "all");
  assert.equal(eyeglases.matchMode, "partial");
  assert.equal(eyeglases.matches[0].id, "AIR-2026-0433");

  const backpakc = searchFoundItems("olvie backpakc", "all");
  assert.equal(backpakc.matchMode, "partial");
  assert.equal(backpakc.matches[0].id, "AIR-2026-0421");

  // Exact Tier 1 still stays "exact"
  assert.equal(searchFoundItems("black leather wallet", "all").matchMode, "exact");

  // Short-word false-positive rejection (<=4 chars never fuzzy-matched)
  assert.equal(searchFoundItems("bed", "all").totalMatches, 0);
  assert.equal(searchFoundItems("tag", "all").totalMatches, 0);
  assert.equal(searchFoundItems("coat", "all").totalMatches, 0);
  assert.equal(searchFoundItems("ring", "all").totalMatches, 0);

  // Numeric & ID protection (digits strictly exact)
  assert.equal(searchFoundItems("Terminal 9", "all").totalMatches, 0);
  assert.equal(searchFoundItems("AIR-2026-0419", "all").totalMatches, 0);

  // Unrelated misspelled items strictly rejected
  assert.equal(searchFoundItems("umbrela", "all").totalMatches, 0);
  assert.equal(searchFoundItems("surfborad", "all").totalMatches, 0);
  assert.equal(searchFoundItems("passprot", "all").totalMatches, 0);
});

test("Deterministic bridge guard rejects empty and context-only queries while preserving direct website browse-all and specific-category bridge search", async () => {
  const bridgeRegistry = buildBridgeRegistry();
  const ref = `${SITE_SCOPE.base}/${SITE_SCOPE.network}#search_found_items`;

  // Bridge schema contains no inventory-specific examples or browse-all hint
  const bridgeEntry = [...bridgeRegistry.entries.values()].find((e) => e.name === "search_found_items");
  assert.doesNotMatch(bridgeEntry.inputSchema.properties.query.description, /omit to browse all/i);
  assert.doesNotMatch(bridgeEntry.inputSchema.properties.query.description, /black leather wallet/i);

  // Empty, whitespace, venue-only, date-only, and vague context-only queries are deterministically rejected on bridge
  const rejectedInputs = [
    {},
    { query: "" },
    { query: "   ", category: "all" },
    { query: "airport yesterday" },
    { query: "misplaced something yesterday while travelling" },
    { query: "2026-12-18" },
  ];
  for (const args of rejectedInputs) {
    const plan = bridgeRegistry.prepare({ kind: "action", action: ref, arguments: args });
    const res = await bridgeRegistry.execute(plan, () => true, "bridge-reject");
    assert.equal(res[0].status, "succeeded");
    assert.equal(res[0].result.ok, false, `Expected bridge rejection for ${JSON.stringify(args)}`);
    assert.equal(res[0].result.field, "query");
  }

  // Specific category on bridge remains functional
  const catPlan = bridgeRegistry.prepare({ kind: "action", action: ref, arguments: { category: "bags" } });
  const catRes = await bridgeRegistry.execute(catPlan, () => true, "bridge-cat");
  assert.equal(catRes[0].result.ok, true);
  assert.ok(catRes[0].result.totalMatches >= 1);

  // Direct website browse-all remains completely intact
  assert.equal(searchFoundItems("", "all").totalMatches, 6);
});
