import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ActionRegistry } from "../runtime/actions.js";
import { parseHocon } from "../runtime/hocon.js";
import {
  assessConfidence,
  CoordinatorStore,
  getPartners,
  PARTNER_STATUSES,
  rankMatches,
  resolveSafeClaimUrl,
  scoreToConfidence,
  validateLostReport,
} from "../js/coordinator-data.js";
import { CoordinatorPage } from "../js/coordinator-page.js";
import { App } from "../js/app.js";
import { registerActions as registerSiteActions } from "../site-actions.js";
import { AssistantMount } from "../site.js";
import { getAllFoundItems as getAirportItems, searchFoundItems as searchAirport } from "../../airport/js/airport-data.js";
import { getAllFoundItems as getHotelItems, searchFoundItems as searchHotel } from "../../hotel/js/hotel-data.js";
import { getAllFoundItems as getTaxiItems, searchFoundItems as searchTaxi } from "../../taxi/js/taxi-data.js";
import { getAllFoundItems as getMallItems, searchFoundItems as searchMall } from "../../mall/js/mall-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COORD_SCOPE = { base: "http://localhost:8081", network: "lostlink_coordinator" };

function buildCoordinatorRegistry() {
  const registry = new ActionRegistry();
  registerSiteActions({ register: (def) => registry.register(COORD_SCOPE, def) });
  return registry;
}

test("partner registry exposes exactly four canonical demo partners", () => {
  const partners = getPartners();
  assert.equal(partners.length, 4);
  assert.deepEqual(
    partners.map((p) => p.id),
    ["airport", "hotel", "taxi", "mall"]
  );
  assert.equal(partners[0].origin, "http://127.0.0.1:8082");
  assert.equal(partners[1].origin, "http://127.0.0.1:8083");
  assert.equal(partners[2].origin, "http://127.0.0.1:8084");
  assert.equal(partners[3].origin, "http://127.0.0.1:8085");
});

test("validateLostReport validates required and optional fields and rejects null/invalid inputs", () => {
  const valid = validateLostReport({
    category: "accessories",
    description: "Black leather bifold wallet with metallic clasp",
    color: "Black",
    dateLost: "2026-12-12",
    locationHints: ["Terminal 2", "Gate B14"],
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.report.category, "accessories");
  assert.equal(valid.report.color, "black");
  assert.equal(valid.report.dateLost, "2026-12-12");

  // Optional fields omitted when empty string
  const minimal = validateLostReport({
    category: "bags",
    description: "Olive canvas weekend backpack",
    color: "",
    dateLost: "",
  });
  assert.equal(minimal.ok, true);
  assert.equal("color" in minimal.report, false);
  assert.equal("dateLost" in minimal.report, false);

  // Rejections
  assert.equal(validateLostReport(null).ok, false);
  assert.equal(validateLostReport({ category: "invalid", description: "Black leather wallet" }).ok, false);
  assert.equal(validateLostReport({ category: "bags", description: "short" }).ok, false);
  assert.equal(validateLostReport({ category: "bags", description: "a".repeat(501) }).ok, false);
  assert.equal(validateLostReport({ category: "bags", description: "Olive canvas backpack", color: null }).ok, false);
  assert.equal(validateLostReport({ category: "bags", description: "Olive canvas backpack", dateLost: null }).ok, false);
  assert.equal(validateLostReport({ category: "bags", description: "Olive canvas backpack", dateLost: "2026-02-30" }).ok, false);
});

test("category scoring awards +30 for exact match and 0 for mismatch or 'other'", () => {
  const exact = rankMatches(
    { category: "bags", description: "unmatched xyzzy item" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-1", title: "Backpack", category: "bags" }],
      },
    ]
  );
  assert.equal(exact.ok, true);
  assert.equal(exact.rankedMatches[0].score, 30);

  const mismatch = rankMatches(
    { category: "electronics", description: "unmatched xyzzy item" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-1", title: "Backpack", category: "bags" }],
      },
    ]
  );
  assert.equal(mismatch.rankedMatches[0].score, 0);

  const otherCat = rankMatches(
    { category: "other", description: "unmatched xyzzy item" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-1", title: "Umbrella", category: "other" }],
      },
    ]
  );
  assert.equal(otherCat.rankedMatches[0].score, 0);
});

test("keyword scoring uses unique normalized report tokens as denominator (up to +40)", () => {
  // Report tokens: ["black", "leather", "wallet", "clasp"] => D = 4
  // Candidate matches 2/4 ("black", "wallet") => round(2/4 * 40) = 20
  const half = rankMatches(
    { category: "other", description: "black leather wallet clasp wallet" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-1", title: "Black wallet" }],
      },
    ]
  );
  assert.equal(half.reportTokenCount, 4);
  assert.equal(half.rankedMatches[0].score, 20);

  // Full 4/4 match => +40
  const full = rankMatches(
    { category: "other", description: "black leather wallet clasp" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-1", title: "Black leather wallet with metallic clasp" }],
      },
    ]
  );
  assert.equal(full.rankedMatches[0].score, 40);
});

test("color scoring awards +15 on explicit color match and 0 otherwise", () => {
  const matched = rankMatches(
    { category: "other", description: "xyzzy unknown object", color: "silver" },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-1", title: "Silver laptop", color: "silver" }],
      },
    ]
  );
  assert.equal(matched.rankedMatches[0].score, 15);

  const missed = rankMatches(
    { category: "other", description: "xyzzy unknown object", color: "red" },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-1", title: "Silver laptop", color: "silver" }],
      },
    ]
  );
  assert.equal(missed.rankedMatches[0].score, 0);
});

test("date proximity scoring awards +15 (<=1d), +8 (<=3d), +3 (<=7d), and 0 (>7d)", () => {
  const runDate = (dateFound) =>
    rankMatches(
      { category: "other", description: "xyzzy unknown object", dateLost: "2026-12-10" },
      [
        {
          partnerId: "taxi",
          status: "matched",
          matches: [{ itemRef: "TAX-1", title: "Item", dateFound }],
        },
      ]
    ).rankedMatches[0].score;

  assert.equal(runDate("2026-12-10"), 15); // same day
  assert.equal(runDate("2026-12-11"), 15); // +1 day
  assert.equal(runDate("2026-12-09"), 15); // -1 day
  assert.equal(runDate("2026-12-13"), 8);  // +3 days
  assert.equal(runDate("2026-12-17"), 3);  // +7 days
  assert.equal(runDate("2026-12-18"), 0);  // +8 days
});

test("confidence boundaries and maximum 100-point cap (ignoring LLM-supplied score)", () => {
  assert.equal(scoreToConfidence(100), "high");
  assert.equal(scoreToConfidence(70), "high");
  assert.equal(scoreToConfidence(69), "medium");
  assert.equal(scoreToConfidence(40), "medium");
  assert.equal(scoreToConfidence(39), "low");
  assert.equal(scoreToConfidence(0), "low");

  // Full perfect match: +30 category +40 keywords +15 color +15 date = 100
  const perfect = rankMatches(
    {
      category: "accessories",
      description: "black leather wallet",
      color: "black",
      dateLost: "2026-12-12",
    },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [
          {
            itemRef: "AIR-2026-0412",
            category: "accessories",
            title: "Black leather wallet",
            dateFound: "2026-12-12",
            score: 5, // malicious/LLM score must be ignored
            confidence: "low",
          },
        ],
      },
    ]
  );
  assert.equal(perfect.rankedMatches[0].score, 100);
  assert.equal(perfect.rankedMatches[0].confidence, "high");
  assert.ok(perfect.rankedMatches[0].matchReasons.length >= 4);
});

test("deterministic tie-breaking: score desc -> dateFound desc -> partnerId asc -> itemRef asc", () => {
  const result = rankMatches(
    { category: "bags", description: "xyzzy unknown object" },
    [
      {
        partnerId: "taxi",
        status: "matched",
        matches: [
          { itemRef: "TAX-2", title: "Bag B", category: "bags", dateFound: "2026-12-12" },
          { itemRef: "TAX-1", title: "Bag A", category: "bags", dateFound: "2026-12-12" },
        ],
      },
      {
        partnerId: "airport",
        status: "matched",
        matches: [
          { itemRef: "AIR-9", title: "Bag Older", category: "bags", dateFound: "2026-12-12" },
          { itemRef: "AIR-1", title: "Bag Newer", category: "bags", dateFound: "2026-12-14" },
        ],
      },
    ]
  );

  // All 4 have score 30; sorted by dateFound desc, then partnerId asc, then itemRef asc
  assert.deepEqual(
    result.rankedMatches.map((m) => `${m.partnerId}:${m.itemRef}`),
    ["airport:AIR-1", "airport:AIR-9", "taxi:TAX-1", "taxi:TAX-2"]
  );
  assert.deepEqual(
    result.rankedMatches.map((m) => m.rank),
    [1, 2, 3, 4]
  );
});

test("security: rejects invalid partner IDs and blocks spoofed external/javascript claim URLs", () => {
  const airport = getPartners()[0];
  assert.equal(
    resolveSafeClaimUrl("http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412", airport, "AIR-2026-0412").usedFallback,
    false
  );

  const spoofedExternal = resolveSafeClaimUrl("https://evil.example/steal", airport, "AIR-2026-0412");
  assert.equal(spoofedExternal.usedFallback, true);
  assert.equal(spoofedExternal.claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");

  const spoofedJs = resolveSafeClaimUrl("javascript:alert(1)", airport, "AIR-2026-0412");
  assert.equal(spoofedJs.usedFallback, true);
  assert.equal(spoofedJs.claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");

  const wrongPartnerOrigin = resolveSafeClaimUrl("http://127.0.0.1:8083/#track-claim?ref=AIR-2026-0412", airport, "AIR-2026-0412");
  assert.equal(wrongPartnerOrigin.usedFallback, true);
  assert.equal(wrongPartnerOrigin.claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");

  const res = rankMatches(
    { category: "accessories", description: "Black leather wallet" },
    [
      {
        partnerId: "rogue_partner",
        status: "matched",
        matches: [{ itemRef: "ROG-1", title: "Black leather wallet", claimUrl: "https://evil.example" }],
      },
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0412", title: "Black leather wallet", claimUrl: "https://phish.example/claim" }],
      },
    ]
  );
  assert.deepEqual(res.rejectedPartnerIds, ["rogue_partner"]);
  assert.equal(res.rankedMatches.length, 1);
  assert.equal(res.rankedMatches[0].claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");
  assert.equal(res.rankedMatches[0].claimUrlFallbackUsed, true);
});

test("all six partner statuses are preserved separately and distinctly", () => {
  const report = { category: "accessories", description: "Black leather wallet" };

  // Batch 1: matched, no_match, declined, unreachable
  const batch1 = rankMatches(report, [
    {
      partnerId: "airport",
      status: "matched",
      matches: [{ itemRef: "AIR-2026-0412", category: "accessories", title: "Black leather wallet" }],
    },
    { partnerId: "hotel", status: "no_match", matches: [] },
    { partnerId: "taxi", status: "declined", reason: "Visitor declined consent card." },
    { partnerId: "mall", status: "unreachable", reason: "Failed to fetch manifest." },
  ]);
  assert.deepEqual(
    batch1.partnerStatuses.map((s) => `${s.partnerId}:${s.status}`),
    ["airport:matched", "hotel:no_match", "taxi:declined", "mall:unreachable"]
  );

  // Batch 2: error + not_contacted (omitted partners default to not_contacted)
  const batch2 = rankMatches(report, [
    { partnerId: "hotel", status: "error", reason: "Partner network failed during execution." },
  ]);
  assert.deepEqual(
    batch2.partnerStatuses.map((s) => `${s.partnerId}:${s.status}`),
    ["airport:not_contacted", "hotel:error", "taxi:not_contacted", "mall:not_contacted"]
  );
  assert.equal(PARTNER_STATUSES.length, 6);
});

test("handles empty and malformed inputs cleanly and repeated calls produce identical results", () => {
  const report = {
    category: "electronics",
    description: "Wireless noise-cancelling headphones",
    color: "charcoal",
    dateLost: "2026-12-13",
  };
  assert.equal(rankMatches(report, "not-an-array").ok, false);

  const empty = rankMatches(report, []);
  assert.equal(empty.ok, true);
  assert.equal(empty.rankedMatches.length, 0);
  assert.ok(empty.partnerStatuses.every((s) => s.status === "not_contacted"));

  const malformedInput = [
    null,
    { partnerId: "airport", status: "matched", matches: [null, { itemRef: "", title: "No ref" }, { itemRef: "AIR-2026-0418", category: "electronics", title: "Wireless over-ear headphones", description: "Charcoal noise-cancelling headphones", dateFound: "2026-12-13" }] },
  ];
  const run1 = rankMatches(report, malformedInput);
  const run2 = rankMatches(report, malformedInput);
  assert.deepEqual(run1, run2);
  assert.equal(run1.rankedMatches.length, 1);

  // Headless CoordinatorPage store test
  const page = new CoordinatorPage(null, new CoordinatorStore());
  const saved = page.saveLostReport(report);
  assert.equal(saved.ok, true);
  assert.equal(page.getState().activeReport.reportId, "LL-RPT-0001");
});

test("site-actions.js registers exactly three local-only actions with expected effects", () => {
  const registry = buildCoordinatorRegistry();
  const catalog = registry.catalog(COORD_SCOPE);
  assert.equal(catalog.length, 3);

  const byName = new Map(catalog.map((a) => [a.name, a]));
  assert.deepEqual(
    [...byName.keys()],
    ["get_coordinator_state", "save_lost_report", "rank_matches"]
  );
  for (const action of catalog) {
    assert.equal(action.availability, "local-only");
  }
  assert.equal(byName.get("get_coordinator_state").effect, "read");
  assert.equal(byName.get("save_lost_report").effect, "irreversible");
  assert.equal(byName.get("rank_matches").effect, "write");
});

test("Coordinator actions enforce strict schemas, reject LLM score injection, and execute deterministically", async () => {
  const store = new CoordinatorStore();
  App.page = new CoordinatorPage(null, store);
  const registry = buildCoordinatorRegistry();
  const ref = (name) => `${COORD_SCOPE.base}/${COORD_SCOPE.network}#${name}`;

  // 1. get_coordinator_state
  const statePlan = registry.prepare({ kind: "action", action: ref("get_coordinator_state"), arguments: {} });
  const stateRes = await registry.execute(statePlan, () => true, "test-state");
  assert.equal(stateRes[0].status, "succeeded");
  assert.equal(stateRes[0].result.partners.length, 4);

  // Extra field rejected on get_coordinator_state
  assert.throws(
    () => registry.prepare({ kind: "action", action: ref("get_coordinator_state"), arguments: { extra: 1 } }),
    /Unexpected/
  );

  // 2. save_lost_report invalid business input rejected without mutating state
  const badPlan = registry.prepare({
    kind: "action",
    action: ref("save_lost_report"),
    arguments: { category: "bags", description: "short" },
  });
  const badRes = await registry.execute(badPlan, () => true, "test-save-bad");
  assert.equal(badRes[0].result.ok, false);
  assert.equal(store.activeReport, null);

  // Valid save_lost_report updates state
  const goodPlan = registry.prepare({
    kind: "action",
    action: ref("save_lost_report"),
    arguments: {
      category: "accessories",
      description: "Black leather bifold wallet with metallic clasp",
      color: "black",
      dateLost: "2026-12-12",
      locationHints: ["Terminal 2"],
    },
  });
  const goodRes = await registry.execute(goodPlan, () => true, "test-save-good");
  assert.equal(goodRes[0].result.ok, true);
  assert.equal(store.activeReport.reportId, "LL-RPT-0001");

  // 3. rank_matches blocks LLM score/confidence injection at schema layer
  assert.throws(
    () =>
      registry.prepare({
        kind: "action",
        action: ref("rank_matches"),
        arguments: {
          report: { category: "accessories", description: "Black leather wallet" },
          partnerResults: [
            {
              partnerId: "airport",
              status: "matched",
              matches: [{ itemRef: "AIR-2026-0412", title: "Black leather wallet", score: 99 }],
            },
          ],
        },
      }),
    /Unexpected/
  );

  // Valid rank_matches executes deterministically and pins spoofed claimUrl
  const rankPlan = registry.prepare({
    kind: "action",
    action: ref("rank_matches"),
    arguments: {
      report: {
        category: "accessories",
        description: "Black leather wallet",
        color: "black",
        dateLost: "2026-12-12",
      },
      partnerResults: [
        {
          partnerId: "airport",
          status: "matched",
          matches: [
            {
              itemRef: "AIR-2026-0412",
              title: "Black leather wallet",
              category: "accessories",
              dateFound: "2026-12-12",
              claimUrl: "https://evil.example/claim",
            },
          ],
        },
        { partnerId: "hotel", status: "unreachable", reason: "Offline" },
      ],
    },
  });
  const rankRes = await registry.execute(rankPlan, () => true, "test-rank");
  assert.equal(rankRes[0].status, "succeeded");
  assert.equal(rankRes[0].result.ok, true);
  assert.equal(rankRes[0].result.rankedMatches[0].score, 100);
  assert.equal(rankRes[0].result.rankedMatches[0].confidence, "high");
  assert.equal(rankRes[0].result.rankedMatches[0].claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");
  assert.equal(rankRes[0].result.partnerStatuses.find((p) => p.partnerId === "hotel").status, "unreachable");
});

test("HOCON, manifest, links.json, bridge isolation, and generated artifacts are consistent", () => {
  const hocon = parseHocon(fs.readFileSync(path.join(ROOT, "lostlink_coordinator.hocon"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-manifest.json"), "utf8"));
  const links = JSON.parse(fs.readFileSync(path.join(ROOT, "links.json"), "utf8"));
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "lostlink_coordinator.network.json"), "utf8"));
  const agentMcp = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-mcp.json"), "utf8"));
  const wellKnownLink = JSON.parse(fs.readFileSync(path.join(ROOT, ".well-known", "nsdeploy.json"), "utf8"));
  const wellKnownAgent = JSON.parse(fs.readFileSync(path.join(ROOT, ".well-known", "nsdeploy-agent.json"), "utf8"));
  const bridgeManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "bridge", "agent-manifest.json"), "utf8"));

  // Single front agent, closed peer policy, 4 exact partner origins
  assert.equal(hocon.tools.length, 1);
  assert.equal(hocon.tools[0].name, "lostlink_coordinator");
  assert.equal(manifest.networks[0].name, "lostlink_coordinator");
  assert.equal(manifest.networks[0].front_man, "lostlink_coordinator");
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.equal(manifest.deployment.mode, "static");

  const expectedOrigins = [
    "http://127.0.0.1:8082",
    "http://127.0.0.1:8083",
    "http://127.0.0.1:8084",
    "http://127.0.0.1:8085",
  ];
  assert.deepEqual(manifest.allowed_peers, expectedOrigins);

  const expectedPartnerUrls = [
    "http://127.0.0.1:8082/airport_lost_found",
    "http://127.0.0.1:8083/hotel_lost_found",
    "http://127.0.0.1:8084/taxi_lost_found",
    "http://127.0.0.1:8085/mall_lost_found",
  ];
  assert.deepEqual(Object.keys(hocon.link_labels), expectedPartnerUrls);
  for (const url of expectedPartnerUrls) {
    assert.ok(hocon.tools[0].tools.includes(url));
  }

  // Exact metadata parity
  assert.equal(hocon.metadata.description, manifest.networks[0].description);
  assert.deepEqual(hocon.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.ok(Object.hasOwn(links.networks, "lostlink_coordinator"));

  // No partner-accessible write or read actions on Coordinator bridge
  assert.equal(fs.existsSync(path.join(ROOT, "bridge", "bridge-actions.js")), false);
  assert.equal(bridgeManifest.actions?.module, undefined);
  assert.equal(fs.existsSync(path.join(ROOT, "bridge", "action-bridge.html")), true);

  // Generated artifact consistency
  assert.equal(network.tools[0].name, "lostlink_coordinator");
  assert.equal(agentMcp.network, "lostlink_coordinator");
  assert.equal(wellKnownLink.exports[0].network, "lostlink_coordinator");
  assert.equal(wellKnownAgent.front_man, "lostlink_coordinator");
  assert.equal(typeof AssistantMount.GREETING, "string");
});

test("rank_matches updates visible #partner-status-grid and #ranked-results-list panels safely via createElement/textContent", async () => {
  // Minimal DOM stand-in verifying createElement/textContent rendering without innerHTML
  class StubNode {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = "";
      this.textContent = "";
      this.attributes = new Map();
      this.children = [];
    }
    get firstChild() {
      return this.children[0] || null;
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
    }
    append(...nodes) {
      for (const n of nodes) this.children.push(n);
    }
    removeChild(n) {
      const idx = this.children.indexOf(n);
      if (idx >= 0) this.children.splice(idx, 1);
    }
    collectText() {
      return [this.textContent, ...this.children.map((c) => (typeof c === "string" ? c : c.collectText()))].filter(Boolean).join(" ");
    }
    findAll(predicate, out = []) {
      if (predicate(this)) out.push(this);
      for (const c of this.children) {
        if (c instanceof StubNode) c.findAll(predicate, out);
      }
      return out;
    }
  }

  const partnerGrid = new StubNode("div");
  const resultsList = new StubNode("div");
  const fakeDoc = {
    getElementById: (id) => (id === "partner-status-grid" ? partnerGrid : id === "ranked-results-list" ? resultsList : null),
    createElement: (tag) => new StubNode(tag),
  };

  const store = new CoordinatorStore();
  App.page = new CoordinatorPage(fakeDoc, store);
  const registry = buildCoordinatorRegistry();
  const rankRef = `${COORD_SCOPE.base}/${COORD_SCOPE.network}#rank_matches`;

  const plan = registry.prepare({
    kind: "action",
    action: rankRef,
    arguments: {
      report: {
        category: "accessories",
        description: "black leather wallet",
        color: "black",
        dateLost: "2026-12-12",
      },
      partnerResults: [
        {
          partnerId: "airport",
          status: "matched",
          matches: [
            {
              itemRef: "AIR-2026-0412",
              title: "Black leather bifold wallet",
              category: "accessories",
              description: "Matte black leather wallet with a metallic clasp",
              location: "Terminal 2 · Gate B14",
              dateFound: "2026-12-12",
              claimUrl: "https://spoofed.example/phish",
            },
          ],
        },
        { partnerId: "hotel", status: "unreachable", reason: "Failed to fetch" },
        { partnerId: "taxi", status: "declined", reason: "User declined" },
        { partnerId: "mall", status: "unreachable", reason: "Failed to fetch" },
      ],
    },
  });

  const res = await registry.execute(plan, () => true, "test-ui-rank");
  assert.equal(res[0].status, "succeeded");
  assert.equal(res[0].result.ok, true);

  // Verify 4 partner status cards rendered with distinct statuses
  assert.equal(partnerGrid.children.length, 4);
  const statusText = partnerGrid.collectText();
  assert.match(statusText, /Matched/);
  assert.match(statusText, /Unreachable/);
  assert.match(statusText, /Declined by User/);

  // Verify ranked match card rendered with deterministic score, confidence, matchReasons, and Airport claimUrl
  assert.equal(resultsList.children.length, 1);
  const renderedText = resultsList.collectText();
  assert.match(renderedText, /RANK #1/);
  assert.match(renderedText, /100/);
  assert.match(renderedText, /high confidence/);
  assert.match(renderedText, /Exact category match/);
  const links = resultsList.findAll((n) => n.tagName === "A");
  assert.equal(links.length, 1);
  assert.equal(links[0].attributes.get("href"), "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0412");
});

test("Hotel activation regression: Airport, Hotel, Taxi, and Mall are active, and dual-partner ranking + Hotel claim URLs work deterministically", () => {
  const partners = getPartners();
  const byId = new Map(partners.map((p) => [p.id, p]));

  assert.equal(byId.get("airport").integrationStatus, "active");
  assert.equal(byId.get("hotel").integrationStatus, "active");
  assert.equal(byId.get("taxi").integrationStatus, "active");
  assert.equal(byId.get("mall").integrationStatus, "active");

  // Hotel claim URL origin validation & fallback
  const hotel = byId.get("hotel");
  const validHotelUrl = resolveSafeClaimUrl("http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0304", hotel, "HOT-2026-0304");
  assert.equal(validHotelUrl.usedFallback, false);
  assert.equal(validHotelUrl.claimUrl, "http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0304");

  const wrongOriginHotelUrl = resolveSafeClaimUrl("http://127.0.0.1:8082/#track-claim?ref=HOT-2026-0304", hotel, "HOT-2026-0304");
  assert.equal(wrongOriginHotelUrl.usedFallback, true);
  assert.equal(wrongOriginHotelUrl.claimUrl, "http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0304");

  const missingHotelUrl = resolveSafeClaimUrl("", hotel, "HOT-2026-0322");
  assert.equal(missingHotelUrl.usedFallback, true);
  assert.equal(missingHotelUrl.claimUrl, "http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0322");

  // Dual-partner deterministic ranking across Airport + Hotel
  const dual = rankMatches(
    {
      category: "electronics",
      description: "Matte black wireless earbuds in charging case",
      color: "black",
      dateLost: "2026-12-15",
    },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [
          {
            itemRef: "AIR-2026-0418",
            category: "electronics",
            title: "Wireless over-ear headphones",
            description: "Charcoal over-ear noise-cancelling headphones inside a zippered fabric travel case.",
            location: "Terminal 1 · Security Lane 4",
            dateFound: "2026-12-13",
            claimUrl: "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0418",
          },
        ],
      },
      {
        partnerId: "hotel",
        status: "matched",
        matches: [
          {
            itemRef: "HOT-2026-0322",
            category: "electronics",
            title: "Wireless earbuds in matte black case",
            description: "Compact true-wireless earbuds inside a matte black pebble-shaped charging case.",
            location: "Grand Lobby · Concierge Lounge",
            dateFound: "2026-12-15",
            claimUrl: "https://evil.example/spoof",
          },
        ],
      },
    ]
  );

  assert.equal(dual.ok, true);
  assert.equal(dual.rankedMatches.length, 2);
  assert.equal(dual.rankedMatches[0].partnerId, "hotel");
  assert.equal(dual.rankedMatches[0].itemRef, "HOT-2026-0322");
  assert.equal(dual.rankedMatches[0].score, 100);
  assert.equal(dual.rankedMatches[0].claimUrl, "http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0322");
  assert.equal(dual.rankedMatches[0].claimUrlFallbackUsed, true);

  assert.equal(dual.rankedMatches[1].partnerId, "airport");
  assert.equal(dual.rankedMatches[1].itemRef, "AIR-2026-0418");
  assert.ok(dual.rankedMatches[0].score > dual.rankedMatches[1].score);
  assert.equal(dual.rankedMatches[1].claimUrl, "http://127.0.0.1:8082/#track-claim?ref=AIR-2026-0418");

  // Unavailable and declined Hotel partner statuses are preserved distinctly
  const declinedHotel = rankMatches(
    { category: "accessories", description: "Navy silk scarf with gold trim" },
    [{ partnerId: "hotel", status: "declined", reason: "Visitor declined consent card." }]
  );
  assert.equal(declinedHotel.partnerStatuses.find((p) => p.partnerId === "hotel").status, "declined");

  const offlineHotel = rankMatches(
    { category: "accessories", description: "Navy silk scarf with gold trim" },
    [{ partnerId: "hotel", status: "unreachable", reason: "Failed to fetch Hotel manifest." }]
  );
  assert.equal(offlineHotel.partnerStatuses.find((p) => p.partnerId === "hotel").status, "unreachable");
});

test("Intelligent ranking: exact outranks synonym, color-family scores +8, color conflict penalizes -5, and clarification triggers on ambiguity/low confidence", () => {
  // 1. Exact description strictly outranks equivalent synonym description
  const exactRes = rankMatches(
    { category: "accessories", description: "eyeglasses frames" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0433", category: "accessories", title: "Tortoiseshell eyeglasses in hard case", description: "Prescription frames with amber tortoiseshell rims" }],
      },
    ]
  );
  const synonymRes = rankMatches(
    { category: "accessories", description: "reading specs" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0433", category: "accessories", title: "Tortoiseshell eyeglasses in hard case", description: "Prescription frames with amber tortoiseshell rims" }],
      },
    ]
  );
  assert.ok(exactRes.rankedMatches[0].score > synonymRes.rankedMatches[0].score);
  assert.ok(synonymRes.rankedMatches[0].score >= 55); // category +30 + concept overlap

  // 2. Approximate color-family (+8) vs conflicting color (-5 penalty without discarding)
  const nearColor = rankMatches(
    { category: "accessories", description: "silk scarf", color: "dark blue" },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-2026-0304", category: "accessories", title: "Navy silk scarf with gold trim" }],
      },
    ]
  );
  const conflictColor = rankMatches(
    { category: "accessories", description: "silk scarf", color: "red" },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-2026-0304", category: "accessories", title: "Navy silk scarf with gold trim" }],
      },
    ]
  );
  assert.equal(nearColor.rankedMatches[0].score, 78); // +30 cat +40 kw +8 color family
  assert.equal(conflictColor.rankedMatches[0].score, 65); // +30 cat +40 kw -5 color conflict
  assert.ok(nearColor.rankedMatches[0].matchReasons.some((r) => /Approximate color-family/.test(r)));
  assert.ok(conflictColor.rankedMatches[0].matchReasons.some((r) => /Color differs/.test(r)));

  // 3. Ambiguous closely tied multi-partner matches trigger needsClarification
  const ambiguous = rankMatches(
    { category: "electronics", description: "wireless audio" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0418", category: "electronics", title: "Wireless over-ear headphones", dateFound: "2026-12-14" }],
      },
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-2026-0322", category: "electronics", title: "Wireless earbuds in matte black case", dateFound: "2026-12-14" }],
      },
    ]
  );
  assert.equal(ambiguous.rankedMatches.length, 2);
  assert.equal(ambiguous.needsClarification, true);
  assert.ok(typeof ambiguous.clarificationHint === "string" && ambiguous.clarificationHint.length > 0);

  // 4. No-match scenario triggers needsClarification
  const noMatch = rankMatches(
    { category: "other", description: "purple surfboard" },
    [
      { partnerId: "airport", status: "no_match", matches: [] },
      { partnerId: "hotel", status: "no_match", matches: [] },
    ]
  );
  assert.equal(noMatch.rankedMatches.length, 0);
  assert.equal(noMatch.needsClarification, true);
  assert.ok(noMatch.clarificationHint);

  // 5. High-confidence unambiguous match sets needsClarification = false and omits clarificationHint
  const clearWinner = rankMatches(
    { category: "accessories", description: "black leather bifold wallet", color: "black", dateLost: "2026-12-12" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0412", category: "accessories", title: "Black leather bifold wallet", dateFound: "2026-12-12" }],
      },
    ]
  );
  assert.equal(clearWinner.rankedMatches[0].score, 100);
  assert.equal(clearWinner.needsClarification, false);
  assert.equal("clarificationHint" in clearWinner, false);
});

test("Regression: normal search, ranking, and clarification never create a lost-item report; explicit save_lost_report requires confirmation", async () => {
  const store = new CoordinatorStore();
  App.page = new CoordinatorPage(null, store);
  const registry = buildCoordinatorRegistry();
  const ref = (name) => `${COORD_SCOPE.base}/${COORD_SCOPE.network}#${name}`;

  // 1. Running get_coordinator_state + rank_matches (with matches and with clarification) creates zero reports
  const statePlan = registry.prepare({ kind: "action", action: ref("get_coordinator_state"), arguments: {} });
  await registry.execute(statePlan, () => true, "search-state");

  const rankPlan = registry.prepare({
    kind: "action",
    action: ref("rank_matches"),
    arguments: {
      report: { category: "electronics", description: "wireless audio" },
      partnerResults: [
        {
          partnerId: "airport",
          status: "matched",
          matches: [{ itemRef: "AIR-2026-0418", category: "electronics", title: "Wireless over-ear headphones" }],
        },
        {
          partnerId: "hotel",
          status: "matched",
          matches: [{ itemRef: "HOT-2026-0322", category: "electronics", title: "Wireless earbuds in matte black case" }],
        },
      ],
    },
  });
  const rankRes = await registry.execute(rankPlan, () => true, "search-rank");
  assert.equal(rankRes[0].status, "succeeded");
  assert.equal(rankRes[0].result.needsClarification, true);
  assert.equal(store.activeReport, null);
  assert.equal(store.reportSequence, 1);

  // 2. save_lost_report validates before confirmation dialog and refuses invalid args without mutating store
  const invalidDialog = AssistantMount.dialogContent({
    action: "save_lost_report",
    origin: COORD_SCOPE.base,
    effect: "irreversible",
    arguments: { category: "bags", description: "short" },
  });
  assert.ok(invalidDialog.refusal);
  assert.equal(store.activeReport, null);

  // 3. Valid save_lost_report: declining confirmation creates zero reports
  const validArgs = {
    category: "accessories",
    description: "Navy silk scarf with gold trim",
    color: "navy",
    dateLost: "2026-12-12",
    locationHints: ["Grand Lobby"],
  };
  const validDialog = AssistantMount.dialogContent({
    action: "save_lost_report",
    origin: COORD_SCOPE.base,
    effect: "irreversible",
    arguments: validArgs,
  });
  assert.equal(validDialog.refusal, undefined);
  assert.equal(validDialog.confirm, "Save report");
  assert.equal(validDialog.details.Category, "accessories");

  const savePlan = registry.prepare({ kind: "action", action: ref("save_lost_report"), arguments: validArgs });
  const declined = await registry.execute(savePlan, () => false, "save-decline");
  assert.equal(declined, null);
  assert.equal(store.activeReport, null);
  assert.equal(store.reportSequence, 1);

  // 4. Explicit confirmation creates LL-RPT-0001
  const confirmed = await registry.execute(savePlan, () => true, "save-confirm");
  assert.equal(confirmed[0].status, "succeeded");
  assert.equal(confirmed[0].result.ok, true);
  assert.equal(confirmed[0].result.report.reportId, "LL-RPT-0001");
  assert.equal(store.activeReport.reportId, "LL-RPT-0001");

  // 5. Rebuilt Coordinator network instructions explicitly forbid saving reports during search
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "lostlink_coordinator.network.json"), "utf8"));
  assert.match(network.tools[0].instructions, /NEVER call website_save_lost_report during a normal search/i);
});

test("Confidence calibration: evidence-gated thresholds, USB-C charger 70 -> medium, earbuds conflict downgrade, missing color != conflict, and clarification", () => {
  // Direct assessConfidence rules
  assert.equal(assessConfidence(80, { hasConflicts: false, exactMatchRatio: 0.75 }), "high");
  assert.equal(assessConfidence(80, { hasConflicts: true, exactMatchRatio: 1.0 }), "medium");
  assert.equal(assessConfidence(80, { hasConflicts: false, exactMatchRatio: 0.5 }), "medium");
  assert.equal(assessConfidence(70, { hasConflicts: false, exactMatchRatio: 1.0 }), "medium");
  assert.equal(assessConfidence(45, { hasConflicts: false, exactMatchRatio: 0.5 }), "medium");
  assert.equal(assessConfidence(44, { hasConflicts: false, exactMatchRatio: 1.0 }), "low");

  // 1. USB-C charger scoring 70 (category +30 + exact tokens +40, no color/date) must NOT be High Confidence
  const charger = rankMatches(
    { category: "electronics", description: "USB-C fast charger" },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [
          {
            itemRef: "HOT-2026-0309",
            category: "electronics",
            title: "USB-C fast charger and braided cable",
            description: "Compact white dual-port USB-C wall adapter with a braided grey charging cable",
          },
        ],
      },
    ]
  );
  assert.equal(charger.rankedMatches[0].score, 70);
  assert.equal(charger.rankedMatches[0].confidence, "medium");
  assert.equal(charger.rankedMatches[0].matchType, "exact");
  assert.equal(charger.rankedMatches[0].conflicts, undefined); // missing color is NOT a conflict
  assert.equal(charger.needsClarification, true);

  // 2. Wireless earbuds with white charging case and blue sticker must be downgraded to medium with conflicts & unconfirmed details
  const earbuds = rankMatches(
    {
      category: "electronics",
      description: "black wireless earbuds with white charging case and blue sticker",
      color: "black",
    },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [
          {
            itemRef: "HOT-2026-0322",
            category: "electronics",
            title: "Wireless earbuds in matte black case",
            description: "Compact true-wireless earbuds inside a matte black pebble-shaped charging case",
          },
        ],
      },
    ]
  );
  assert.equal(earbuds.rankedMatches[0].confidence, "medium");
  assert.equal(earbuds.rankedMatches[0].matchType, "plausible_with_conflicts");
  assert.ok(earbuds.rankedMatches[0].conflicts.some((c) => /white/i.test(c) && /blue/i.test(c)));
  assert.ok(earbuds.rankedMatches[0].unconfirmedDetails.includes("sticker"));
  assert.equal(earbuds.needsClarification, true);
  assert.match(earbuds.clarificationHint, /conflicting details/i);

  // 3. Missing colour on candidate must NOT be treated as a conflict
  const missingCandColor = rankMatches(
    { category: "bags", description: "canvas backpack", color: "olive" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0421", category: "bags", title: "Canvas weekend backpack" }],
      },
    ]
  );
  assert.equal(missingCandColor.rankedMatches[0].conflicts, undefined);

  // 4. Explicit colour conflict triggers clarification & plausible_with_conflicts
  const explicitConflict = rankMatches(
    { category: "accessories", description: "silk scarf", color: "red" },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-2026-0304", category: "accessories", title: "Navy silk scarf with gold trim" }],
      },
    ]
  );
  assert.equal(explicitConflict.rankedMatches[0].confidence, "medium");
  assert.equal(explicitConflict.rankedMatches[0].matchType, "plausible_with_conflicts");
  assert.ok(explicitConflict.rankedMatches[0].conflicts.length > 0);
  assert.equal(explicitConflict.needsClarification, true);

  // 5. Exact match with sufficient evidence (>=80, 0 conflicts, >=0.75 exact coverage) achieves High Confidence
  const highExact = rankMatches(
    {
      category: "accessories",
      description: "black leather bifold wallet",
      color: "black",
      dateLost: "2026-12-12",
    },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [
          {
            itemRef: "AIR-2026-0412",
            category: "accessories",
            title: "Black leather bifold wallet",
            dateFound: "2026-12-12",
          },
        ],
      },
    ]
  );
  assert.equal(highExact.rankedMatches[0].score, 100);
  assert.equal(highExact.rankedMatches[0].confidence, "high");
  assert.equal(highExact.rankedMatches[0].matchType, "exact");
  assert.equal(highExact.needsClarification, false);

  // 6. Synonym match remains distinguishable from exact match (strong_partial, medium confidence even with high score)
  const synonymMatch = rankMatches(
    {
      category: "accessories",
      description: "reading specs",
      dateLost: "2026-12-15",
    },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [
          {
            itemRef: "AIR-2026-0433",
            category: "accessories",
            title: "Tortoiseshell eyeglasses in hard case",
            description: "Prescription frames with amber tortoiseshell rims",
            dateFound: "2026-12-15",
          },
        ],
      },
    ]
  );
  assert.equal(synonymMatch.rankedMatches[0].matchType, "strong_partial");
  assert.equal(synonymMatch.rankedMatches[0].confidence, "medium");
  assert.equal(synonymMatch.needsClarification, true);
});

test("P1 lossless handoff: original description preserved separately from normalized keywords, verbatim partner fields retained, and network instructions enforced", () => {
  const originalDescription = "black wireless erbuds with white charging case and blue sticker";
  const normalizedKeywords = ["wireless", "earbuds", "charging", "case"];
  const partnerDescription = "Compact true-wireless earbuds inside a matte black pebble-shaped charging case, recovered near the concierge desk.";
  const partnerClaimUrl = "http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0322";

  const ranked = rankMatches(
    {
      category: "electronics",
      description: originalDescription,
      color: "black",
      keywords: normalizedKeywords,
    },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [
          {
            itemRef: "HOT-2026-0322",
            category: "electronics",
            title: "Wireless earbuds in matte black case",
            description: partnerDescription,
            location: "Grand Lobby · Concierge Lounge",
            dateFound: "2026-12-15",
            claimUrl: partnerClaimUrl,
          },
        ],
      },
    ]
  );

  // 1 & 2. Original description preserved verbatim and separate from normalized keywords
  assert.equal(ranked.ok, true);
  assert.equal(ranked.report.description, originalDescription);
  assert.deepEqual(ranked.report.keywords, normalizedKeywords);

  // 3 & 4. Partner item ID, verbatim description, and claim URL remain unchanged
  const top = ranked.rankedMatches[0];
  assert.equal(top.itemRef, "HOT-2026-0322");
  assert.equal(top.description, partnerDescription);
  assert.equal(top.claimUrl, partnerClaimUrl);
  assert.equal(top.claimUrlFallbackUsed, false);

  // 5 & 6. Conflicting secondary colors and unconfirmed details remain intact; missing report fields are not invented
  assert.equal("dateLost" in ranked.report, false);
  assert.ok(top.conflicts.some((c) => /white/i.test(c) && /blue/i.test(c)));
  assert.ok(top.unconfirmedDetails.includes("sticker"));
  assert.equal(top.matchType, "plausible_with_conflicts");
  assert.equal(top.confidence, "medium");

  // Rebuilt Coordinator network enforces P1 rules
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "lostlink_coordinator.network.json"), "utf8"));
  assert.match(network.tools[0].instructions, /Preserve the visitor's original item description faithfully/i);
  assert.match(network.tools[0].instructions, /copy each partner item's id \(as itemRef\).*claimUrl verbatim/i);
  assert.match(network.commondefs.replacement_strings.partner_rules, /Correct obvious spelling mistakes/i);
});

test("P2 typo-tolerant ranking: Exact (1.0) > Typo (0.85) > Synonym (0.75), verbatim description preserved, and color conflicts never overridden", () => {
  const walletCandidate = [
    {
      partnerId: "airport",
      status: "matched",
      matches: [
        {
          itemRef: "AIR-2026-0412",
          category: "accessories",
          title: "Black leather bifold wallet",
          description: "Matte black leather wallet with a metallic clasp, recovered near gate seating.",
          dateFound: "2026-12-12",
        },
      ],
    },
  ];

  // Exact (1.0) vs Typo (0.85) vs Synonym (0.75) hierarchy
  const exactRes = rankMatches({ category: "accessories", description: "leather wallet" }, walletCandidate);
  const typoRes = rankMatches({ category: "accessories", description: "lether wallett" }, walletCandidate);
  const synRes = rankMatches({ category: "accessories", description: "leather billfold" }, walletCandidate);

  assert.equal(exactRes.rankedMatches[0].score, 70); // +30 cat +40 (2/2 * 1.0)
  assert.equal(typoRes.rankedMatches[0].score, 64);  // +30 cat +34 (round(1.7/2 * 40))
  assert.ok(exactRes.rankedMatches[0].score > typoRes.rankedMatches[0].score);
  assert.ok(typoRes.rankedMatches[0].matchReasons.some((r) => /typo: lether, wallett/.test(r)));
  assert.equal(typoRes.rankedMatches[0].matchType, "strong_partial");
  assert.equal(typoRes.report.description, "lether wallett"); // original preserved verbatim

  // Single-token comparison: exact (40) > typo (34) > synonym (30)
  const exact1 = rankMatches({ category: "other", description: "wallet wallet" }, walletCandidate);
  const typo1 = rankMatches({ category: "other", description: "wallett wallett" }, walletCandidate);
  const syn1 = rankMatches({ category: "other", description: "billfold billfold" }, walletCandidate);
  assert.equal(exact1.rankedMatches[0].score, 40);
  assert.equal(typo1.rankedMatches[0].score, 34);
  assert.equal(syn1.rankedMatches[0].score, 30);
  assert.ok(exact1.rankedMatches[0].score > typo1.rankedMatches[0].score);
  assert.ok(typo1.rankedMatches[0].score > syn1.rankedMatches[0].score);
  assert.ok(synRes.rankedMatches[0].score > 0);

  // Misspelled conflicting color ("whtie") still triggers secondary color conflict (never overridden)
  const conflictUnderTypos = rankMatches(
    {
      category: "electronics",
      description: "blcak wireles erbuds with whtie charging case and blue sticker",
      color: "black",
    },
    [
      {
        partnerId: "hotel",
        status: "matched",
        matches: [
          {
            itemRef: "HOT-2026-0322",
            category: "electronics",
            title: "Wireless earbuds in matte black case",
            description: "Compact true-wireless earbuds inside a matte black pebble-shaped charging case.",
          },
        ],
      },
    ]
  );
  const top = conflictUnderTypos.rankedMatches[0];
  assert.equal(conflictUnderTypos.report.description, "blcak wireles erbuds with whtie charging case and blue sticker");
  assert.equal(top.matchType, "plausible_with_conflicts");
  assert.equal(top.confidence, "medium");
  assert.ok(top.conflicts.some((c) => /whtie/i.test(c) && /blue/i.test(c)));
  assert.ok(top.unconfirmedDetails.includes("sticker"));
  assert.equal(conflictUnderTypos.needsClarification, true);
});

test("Coordinator search-first & short-description ranking: short typo reaches rankMatches, saveLostReport still requires >=8 chars, partial consent works, zero auto-reports", async () => {
  const store = new CoordinatorStore();
  App.page = new CoordinatorPage(null, store);
  const registry = buildCoordinatorRegistry();
  const ref = (name) => `${COORD_SCOPE.base}/${COORD_SCOPE.network}#${name}`;

  // 1. Short misspelled description (<8 chars, >=2 chars) passes rankMatches deterministically
  const shortSearchPlan = registry.prepare({
    kind: "action",
    action: ref("rank_matches"),
    arguments: {
      report: {
        category: "accessories",
        description: "scraf",
        keywords: ["scarf"],
      },
      partnerResults: [
        { partnerId: "airport", status: "declined", reason: "Visitor declined consent card." },
        {
          partnerId: "hotel",
          status: "matched",
          matches: [
            {
              itemRef: "HOT-2026-0304",
              category: "accessories",
              title: "Navy silk scarf with gold trim",
              description: "Lightweight navy-blue silk scarf with a subtle gold-bordered hem.",
              location: "Grand Lobby · Lounge Seating",
              dateFound: "2026-12-12",
              claimUrl: "http://127.0.0.1:8083/#track-claim?ref=HOT-2026-0304",
            },
          ],
        },
      ],
    },
  });
  const shortSearchRes = await registry.execute(shortSearchPlan, () => true, "short-typo-search");
  assert.equal(shortSearchRes[0].status, "succeeded");
  const ranked = shortSearchRes[0].result;
  assert.equal(ranked.ok, true);
  assert.equal(ranked.report.description, "scraf");
  assert.deepEqual(ranked.report.keywords, ["scarf"]);
  assert.equal(ranked.rankedMatches.length, 1);
  assert.equal(ranked.rankedMatches[0].partnerId, "hotel");
  assert.equal(ranked.rankedMatches[0].itemRef, "HOT-2026-0304");
  assert.ok(ranked.rankedMatches[0].score > 50);

  // 5. Declining one partner (airport) does not block another permitted partner (hotel)
  assert.equal(ranked.partnerStatuses.find((p) => p.partnerId === "airport").status, "declined");
  assert.equal(ranked.partnerStatuses.find((p) => p.partnerId === "hotel").status, "matched");

  // 8. Zero lost reports automatically created during search/ranking
  assert.equal(store.activeReport, null);
  assert.equal(store.reportSequence, 1);

  // 2. Formal report submission still strictly rejects descriptions shorter than 8 characters
  assert.equal(validateLostReport({ category: "accessories", description: "scraf" }).ok, false);
  assert.equal(store.saveLostReport({ category: "accessories", description: "scraf" }).ok, false);
  assert.equal(store.activeReport, null);

  // Single-character or empty search descriptions are still rejected by rankMatches
  assert.equal(rankMatches({ category: "accessories", description: "a" }, []).ok, false);
  assert.equal(rankMatches({ category: "accessories", description: "" }, []).ok, false);

  // 7. Ambiguous closely tied results still produce clarification without creating a report
  const ambiguous = rankMatches(
    { category: "bags", description: "carry" },
    [
      {
        partnerId: "airport",
        status: "matched",
        matches: [{ itemRef: "AIR-2026-0421", category: "bags", title: "Olive canvas weekend backpack", dateFound: "2026-12-14" }],
      },
      {
        partnerId: "hotel",
        status: "matched",
        matches: [{ itemRef: "HOT-2026-0315", category: "bags", title: "Canvas beach tote with striped handles", dateFound: "2026-12-14" }],
      },
    ]
  );
  assert.equal(ambiguous.ok, true);
  assert.equal(ambiguous.rankedMatches.length, 2);
  assert.equal(ambiguous.needsClarification, true);
  assert.ok(ambiguous.clarificationHint);
  assert.equal(store.activeReport, null);

  // 3, 4 & 6. Rebuilt Coordinator network enforces search-first, item-clue precondition, active-partner default, and non-loss conversational guard
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "lostlink_coordinator.network.json"), "utf8"));
  assert.match(network.tools[0].instructions, /Search-first for real lost items/i);
  assert.match(network.tools[0].instructions, /require >=1 identifiable item clue/i);
  assert.match(network.tools[0].instructions, /If no item clue exists, ask 1 brief question/i);
  assert.match(network.tools[0].instructions, /If no venue is specified.*airport_lost_found, hotel_lost_found, taxi_lost_found, and mall_lost_found/i);
  assert.match(network.tools[0].instructions, /Do NOT trigger partner searches for ordinary conversational questions/i);
  assert.match(network.commondefs.replacement_strings.partner_rules, /never block a partner search just to ask about spelling first/i);
});

test("Deterministic Coordinator context-only guard rejects vague travel/date inputs before ranking and New chat resets both history and activeReport", () => {
  // Context-only inputs with no identifiable item clue are rejected deterministically before ranking
  const contextOnly = rankMatches(
    {
      category: "other",
      description: "I seem to have misplaced something yesterday while travelling. I cannot remember what it was.",
      dateLost: "2026-12-18",
    },
    []
  );
  assert.equal(contextOnly.ok, false);
  assert.equal(contextOnly.field, "description");

  assert.equal(rankMatches({ category: "other", description: "left something at the hotel last night" }, []).ok, false);
  assert.equal(rankMatches({ category: "other", description: "airport yesterday 2026-12-18" }, []).ok, false);

  // Valid incomplete item descriptions and specific categories are still accepted
  assert.equal(rankMatches({ category: "other", description: "small pouch" }, []).ok, true);
  assert.equal(rankMatches({ category: "electronics", description: "charging cord" }, []).ok, true);

  // New chat / engine.resetHistory() clears both conversation history and CoordinatorStore activeReport/lastRankedResult
  const store = new CoordinatorStore();
  App.page = new CoordinatorPage(null, store);
  App.page.saveLostReport({ category: "bags", description: "Medium travel satchel with shoulder strap" });
  App.page.rankPartnerResults({ category: "bags", description: "travel satchel" }, []);
  assert.ok(store.activeReport);
  assert.ok(store.lastRankedResult);

  let historyCleared = false;
  const fakeEngine = {
    history: [{ role: "user", content: "earlier turn" }],
    resetHistory() {
      this.history = [];
      historyCleared = true;
    },
  };
  AssistantMount.bindSessionReset(fakeEngine);
  fakeEngine.resetHistory();

  assert.equal(historyCleared, true);
  assert.equal(fakeEngine.history.length, 0);
  assert.equal(store.activeReport, null);
  assert.equal(store.lastRankedResult, null);
  assert.equal("activeReport" in App.page.getState(), false);
});

test("Phase 4 activation: all four partners are active in registry, UI, greeting, manifest, and network instructions without hardcoded inventory names", () => {
  const partners = getPartners();
  assert.equal(partners.length, 4);
  for (const p of partners) {
    assert.equal(p.integrationStatus, "active", `Expected ${p.id} to be active`);
  }

  // Greeting and state disclaimer reflect all 4 active partners (no "planned" wording)
  assert.match(AssistantMount.GREETING, /Airport, Hotel, Taxi, and Mall/i);
  assert.doesNotMatch(AssistantMount.GREETING, /planned/i);

  const page = new CoordinatorPage(null, new CoordinatorStore());
  const state = page.getState();
  assert.match(state.demoDisclaimer, /four active fictional demo partners/i);
  assert.doesNotMatch(state.demoDisclaimer, /planned/i);

  // index.html shows all four live bridges and zero outdated "Planned" partner labels
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(html, /Port 8082 · Live Bridge/);
  assert.match(html, /Port 8083 · Live Bridge/);
  assert.match(html, /Port 8084 · Live Bridge/);
  assert.match(html, /Port 8085 · Live Bridge/);
  assert.match(html, /MetroCab Co-op \(Demo\)/);
  assert.match(html, /Westgate Galleria Mall \(Demo\)/);
  assert.doesNotMatch(html, /net-pill-planned|diagram-node-planned|2 Planned|planned integrations/i);

  // Compiled network enforces single-venue, multi-venue, all-four parallel routing, individual consent, and zero hardcoded inventory items
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "lostlink_coordinator.network.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-manifest.json"), "utf8"));
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, [
    "http://127.0.0.1:8082",
    "http://127.0.0.1:8083",
    "http://127.0.0.1:8084",
    "http://127.0.0.1:8085",
  ]);
  assert.equal(network.link_labels["http://127.0.0.1:8084/taxi_lost_found"], "MetroCab Co-op (Demo)");
  assert.equal(network.link_labels["http://127.0.0.1:8085/mall_lost_found"], "Westgate Galleria Mall (Demo)");

  const instructions = network.tools[0].instructions;
  assert.match(instructions, /for 1 named venue/i);
  assert.match(instructions, /for multiple named venues, call ONLY those in parallel/i);
  assert.match(instructions, /airport_lost_found, hotel_lost_found, taxi_lost_found, and mall_lost_found in parallel \(individual consent per partner\)/i);
  assert.doesNotMatch(instructions, /planned/i);

  const fullText = `${instructions}\n${network.commondefs.replacement_strings.grounding_rules}\n${network.commondefs.replacement_strings.partner_rules}\n${manifest.networks[0].sample_queries.join("\n")}`.toLowerCase();
  const allItems = [...getAirportItems(), ...getHotelItems(), ...getTaxiItems(), ...getMallItems()];
  for (const item of allItems) {
    assert.equal(
      fullText.includes(item.title.toLowerCase()),
      false,
      `Coordinator AI instructions/samples must not hardcode inventory title "${item.title}"`
    );
    assert.equal(
      fullText.includes(item.id.toLowerCase()),
      false,
      `Coordinator AI instructions/samples must not hardcode inventory ID "${item.id}"`
    );
  }
});

test("Phase 4 multi-partner ranking: real Taxi and Mall search results rank deterministically alongside Airport and Hotel with conflict detection and claim URL security", () => {
  const toCandidate = (item) => ({
    itemRef: item.id,
    category: item.category,
    title: item.title,
    description: item.description,
    location: item.location,
    dateFound: item.dateFound,
    claimUrl: item.claimUrl,
  });

  // 1. Overlapping folding umbrella across Taxi (yellow) and Mall (navy): color + date + area select Taxi #1 and flag color conflict on Mall #2
  const taxiUmbrella = searchTaxi("folding umbrella", "accessories");
  const mallUmbrella = searchMall("folding umbrella", "accessories");
  assert.equal(taxiUmbrella.totalMatches, 1);
  assert.equal(mallUmbrella.totalMatches, 1);

  const umbrellaRank = rankMatches(
    {
      category: "accessories",
      description: "Yellow compact folding umbrella left in rear footwell",
      color: "yellow",
      dateLost: "2026-12-12",
      locationHints: ["Airport Express Corridor"],
    },
    [
      { partnerId: "taxi", status: "matched", matches: taxiUmbrella.matches.map(toCandidate) },
      { partnerId: "mall", status: "matched", matches: mallUmbrella.matches.map(toCandidate) },
      { partnerId: "airport", status: "no_match", matches: [] },
      { partnerId: "hotel", status: "not_contacted" },
    ]
  );

  assert.equal(umbrellaRank.ok, true);
  assert.equal(umbrellaRank.rankedMatches.length, 2);
  assert.equal(umbrellaRank.rankedMatches[0].partnerId, "taxi");
  assert.equal(umbrellaRank.rankedMatches[0].itemRef, "TAX-2026-0501");
  assert.equal(umbrellaRank.rankedMatches[0].claimUrl, "http://127.0.0.1:8084/#track-claim?ref=TAX-2026-0501");
  assert.equal(umbrellaRank.rankedMatches[0].claimUrlFallbackUsed, false);
  assert.equal(umbrellaRank.rankedMatches[1].partnerId, "mall");
  assert.equal(umbrellaRank.rankedMatches[1].itemRef, "MALL-2026-0614");
  assert.equal(umbrellaRank.rankedMatches[1].claimUrl, "http://127.0.0.1:8085/#track-claim?ref=MALL-2026-0614");
  assert.ok(umbrellaRank.rankedMatches[0].score > umbrellaRank.rankedMatches[1].score);
  assert.ok(umbrellaRank.rankedMatches[1].conflicts?.length >= 1, "Expected color conflict on navy umbrella for yellow query");

  // 2. Overlapping wireless earbuds across Hotel (matte black) and Mall (white glossy): Mall wins cleanly for white earbuds near cinema
  const hotelEarbuds = searchHotel("wireless earbuds", "electronics");
  const mallEarbuds = searchMall("wireless earbuds", "electronics");
  const earbudsRank = rankMatches(
    {
      category: "electronics",
      description: "White wireless earbuds in glossy charging case",
      color: "white",
      dateLost: "2026-12-13",
      locationHints: ["Cinema Lobby"],
    },
    [
      { partnerId: "hotel", status: "matched", matches: hotelEarbuds.matches.map(toCandidate) },
      { partnerId: "mall", status: "matched", matches: mallEarbuds.matches.map(toCandidate) },
    ]
  );
  assert.equal(earbudsRank.ok, true);
  assert.equal(earbudsRank.rankedMatches[0].partnerId, "mall");
  assert.equal(earbudsRank.rankedMatches[0].itemRef, "MALL-2026-0605");
  assert.equal(earbudsRank.rankedMatches[0].confidence, "high");
  assert.equal(earbudsRank.rankedMatches[1].partnerId, "hotel");
  assert.ok(earbudsRank.rankedMatches[0].score > earbudsRank.rankedMatches[1].score);

  // 3. Overlapping leather wallet across Airport (black bifold) and Mall (cognac zip) + typo tolerance
  const airportWallet = searchAirport("leather wallet", "accessories");
  const mallWallet = searchMall("leather wallet", "accessories");
  const walletRank = rankMatches(
    {
      category: "accessories",
      description: "Cognac lether zip wallett near food court",
      color: "brown",
      dateLost: "2026-12-12",
    },
    [
      { partnerId: "airport", status: "matched", matches: airportWallet.matches.map(toCandidate) },
      { partnerId: "mall", status: "matched", matches: mallWallet.matches.map(toCandidate) },
    ]
  );
  assert.equal(walletRank.ok, true);
  assert.equal(walletRank.rankedMatches[0].partnerId, "mall");
  assert.equal(walletRank.rankedMatches[0].itemRef, "MALL-2026-0601");
  assert.equal(walletRank.rankedMatches[1].partnerId, "airport");
  assert.ok(walletRank.rankedMatches[0].score > walletRank.rankedMatches[1].score);

  // 4. Taxi and Mall claim URL origin validation & spoof replacement
  const partnersById = new Map(getPartners().map((p) => [p.id, p]));
  const taxiPartner = partnersById.get("taxi");
  const mallPartner = partnersById.get("mall");

  const validTaxiUrl = resolveSafeClaimUrl("http://127.0.0.1:8084/#track-claim?ref=TAX-2026-0508", taxiPartner, "TAX-2026-0508");
  assert.equal(validTaxiUrl.usedFallback, false);
  assert.equal(validTaxiUrl.claimUrl, "http://127.0.0.1:8084/#track-claim?ref=TAX-2026-0508");

  const spoofedTaxiUrl = resolveSafeClaimUrl("http://127.0.0.1:8085/#track-claim?ref=TAX-2026-0508", taxiPartner, "TAX-2026-0508");
  assert.equal(spoofedTaxiUrl.usedFallback, true);
  assert.equal(spoofedTaxiUrl.claimUrl, "http://127.0.0.1:8084/#track-claim?ref=TAX-2026-0508");

  const validMallUrl = resolveSafeClaimUrl("http://127.0.0.1:8085/#track-claim?ref=MALL-2026-0622", mallPartner, "MALL-2026-0622");
  assert.equal(validMallUrl.usedFallback, false);
  assert.equal(validMallUrl.claimUrl, "http://127.0.0.1:8085/#track-claim?ref=MALL-2026-0622");

  const spoofedMallUrl = resolveSafeClaimUrl("https://evil.example/claim?ref=MALL-2026-0622", mallPartner, "MALL-2026-0622");
  assert.equal(spoofedMallUrl.usedFallback, true);
  assert.equal(spoofedMallUrl.claimUrl, "http://127.0.0.1:8085/#track-claim?ref=MALL-2026-0622");
});

test("Phase 4 fault isolation, tie-breaking, Taxi/Mall context-only rejection, and session isolation across all four partners", () => {
  // 1. Mixed 4-partner outcomes (matched + declined + unreachable + error) preserve every status without breaking ranking or creating reports
  const store = new CoordinatorStore();
  const page = new CoordinatorPage(null, store);
  App.page = page;

  const mixed = page.rankPartnerResults(
    {
      category: "electronics",
      description: "Matte slate portable power bank with USB-C cable",
      dateLost: "2026-12-13",
    },
    [
      { partnerId: "airport", status: "unreachable", reason: "Partner server offline." },
      { partnerId: "hotel", status: "error", reason: "Composition deadline reached before contacting partner." },
      {
        partnerId: "taxi",
        status: "matched",
        matches: [
          {
            itemRef: "TAX-2026-0504",
            category: "electronics",
            title: "Matte slate portable power bank",
            description: "Slim dark grey 10,000mAh portable battery charger with a built-in USB-C cable, recovered between rear seat cushions.",
            location: "Downtown Financial Loop · Backseat Cushion",
            dateFound: "2026-12-13",
            claimUrl: "http://127.0.0.1:8084/#track-claim?ref=TAX-2026-0504",
          },
        ],
      },
      { partnerId: "mall", status: "declined", reason: "Visitor declined consent card." },
    ]
  );

  assert.equal(mixed.ok, true);
  assert.equal(mixed.rankedMatches.length, 1);
  assert.equal(mixed.rankedMatches[0].partnerId, "taxi");
  assert.equal(mixed.rankedMatches[0].itemRef, "TAX-2026-0504");
  assert.equal(mixed.partnerStatuses.find((s) => s.partnerId === "airport").status, "unreachable");
  assert.equal(mixed.partnerStatuses.find((s) => s.partnerId === "hotel").status, "error");
  assert.equal(mixed.partnerStatuses.find((s) => s.partnerId === "taxi").status, "matched");
  assert.equal(mixed.partnerStatuses.find((s) => s.partnerId === "mall").status, "declined");
  assert.equal(store.activeReport, null, "Ranking must never auto-create a lost-item report");

  // 2. All-four no-match scenario returns empty rankedMatches with clarificationHint
  const none = rankMatches(
    { category: "accessories", description: "Neon green ski goggles" },
    [
      { partnerId: "airport", status: "no_match", matches: [] },
      { partnerId: "hotel", status: "no_match", matches: [] },
      { partnerId: "taxi", status: "no_match", matches: [] },
      { partnerId: "mall", status: "no_match", matches: [] },
    ]
  );
  assert.equal(none.ok, true);
  assert.equal(none.rankedMatches.length, 0);
  assert.equal(none.needsClarification, true);
  for (const p of none.partnerStatuses) {
    assert.equal(p.status, "no_match");
  }

  // 3. Stable tie-breaking across all four partners (identical score & date -> partnerId asc: airport, hotel, mall, taxi)
  const tied = rankMatches(
    { category: "documents", description: "zippered document folder", dateLost: "2026-12-14" },
    [
      { partnerId: "taxi", status: "matched", matches: [{ itemRef: "TAX-2026-0515", category: "documents", title: "Zippered document folder", dateFound: "2026-12-14" }] },
      { partnerId: "mall", status: "matched", matches: [{ itemRef: "MALL-2026-0618", category: "documents", title: "Zippered document folder", dateFound: "2026-12-14" }] },
      { partnerId: "hotel", status: "matched", matches: [{ itemRef: "HOT-2026-0318", category: "documents", title: "Zippered document folder", dateFound: "2026-12-14" }] },
      { partnerId: "airport", status: "matched", matches: [{ itemRef: "AIR-2026-0425", category: "documents", title: "Zippered document folder", dateFound: "2026-12-14" }] },
    ]
  );
  assert.deepEqual(
    tied.rankedMatches.map((m) => m.partnerId),
    ["airport", "hotel", "mall", "taxi"]
  );

  // 4. Context-only & empty search rejection for Taxi and Mall phrasing
  assert.equal(rankMatches({ category: "other", description: "left something in a cab yesterday" }, []).ok, false);
  assert.equal(rankMatches({ category: "other", description: "shopping at westgate galleria last night" }, []).ok, false);
  assert.equal(rankMatches({ category: "other", description: "   " }, []).ok, false);

  // 5. Session isolation clears 4-partner ranked snapshot on New chat
  assert.ok(store.lastRankedResult);
  const fakeEngine = {
    history: [{ role: "user", content: "find my power bank" }],
    resetHistory() {
      this.history = [];
    },
  };
  AssistantMount.bindSessionReset(fakeEngine);
  fakeEngine.resetHistory();
  assert.equal(fakeEngine.history.length, 0);
  assert.equal(store.lastRankedResult, null);
  assert.equal(store.activeReport, null);
});
