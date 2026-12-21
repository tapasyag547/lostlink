import test from "node:test";
import assert from "node:assert/strict";

import { ActionRegistry } from "../runtime/actions.js";
import { TaxiDeskStore } from "../js/taxi-data.js";
import { registerActions as registerSiteActions, SiteActions } from "../site-actions.js";
import { registerActions as registerBridgeActions } from "../bridge/bridge-actions.js";

const TAXI_SCOPE = { base: "http://127.0.0.1:8084", network: "taxi_lost_found" };

function buildSiteRegistry() {
  const registry = new ActionRegistry();
  registerSiteActions({ register: (def) => registry.register(TAXI_SCOPE, def) });
  return registry;
}

function buildBridgeRegistry() {
  const registry = new ActionRegistry();
  registerBridgeActions({ register: (def) => registry.register(TAXI_SCOPE, def) });
  return registry;
}

test("site-actions.js registers exactly four local-only actions with expected names and effects", () => {
  const registry = buildSiteRegistry();
  const catalog = registry.catalog(TAXI_SCOPE);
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

test("bridge-actions.js exposes only two read-only actions restricted to exact Coordinator origin with schema parity", () => {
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

    // Exact schema and description parity with local site-actions.js
    const localEntry = [...siteRegistry.entries.values()].find((e) => e.name === entry.name);
    assert.ok(localEntry);
    assert.deepEqual(entry.inputSchema, localEntry.inputSchema);
    assert.equal(entry.description, localEntry.description);
  }

  // Exact origin filter matching runtime/action-transport.js
  const allowedFor = (origin) =>
    entries
      .filter((e) => e.availability !== "local-only" && (e.callerOrigins.includes(origin) || e.callerOrigins.includes("*")))
      .map((e) => e.name);

  assert.deepEqual(allowedFor("http://localhost:8081"), ["get_desk_info", "search_found_items"]);
  assert.deepEqual(allowedFor("http://127.0.0.1:8081"), []);
  assert.deepEqual(allowedFor("http://localhost:8080"), []);
  assert.deepEqual(allowedFor("http://127.0.0.1:8082"), []);
  assert.deepEqual(allowedFor("https://evil.example"), []);
});

test("local and bridge input schemas reject unexpected properties and invalid inputs", () => {
  const siteRegistry = buildSiteRegistry();
  const bridgeRegistry = buildBridgeRegistry();
  const ref = (name) => `${TAXI_SCOPE.base}/${TAXI_SCOPE.network}#${name}`;

  for (const registry of [siteRegistry, bridgeRegistry]) {
    assert.throws(
      () => registry.prepare({ kind: "action", action: ref("get_desk_info"), arguments: { extra: 1 } }),
      /Unexpected/
    );
    assert.throws(
      () => registry.prepare({ kind: "action", action: ref("search_found_items"), arguments: { category: "invalid" } }),
      /Invalid/
    );
    assert.throws(
      () => registry.prepare({ kind: "action", action: ref("search_found_items"), arguments: { query: "umbrella", pii: "secret" } }),
      /Unexpected/
    );
  }

  assert.throws(
    () => siteRegistry.prepare({ kind: "action", action: ref("check_claim_status"), arguments: {} }),
    /Missing/
  );
  assert.throws(
    () =>
      siteRegistry.prepare({
        kind: "action",
        action: ref("submit_lost_report"),
        arguments: {
          category: "accessories",
          description: "Yellow folding umbrella",
          location: "Airport Express Corridor",
          date: "2026-02-30",
        },
      }),
    /Invalid/
  );
  assert.throws(
    () => siteRegistry.prepare({ kind: "action", action: ref("submit_claim_request"), arguments: {} }),
    /no longer available/i
  );
});

test("actions execute cleanly and submit_lost_report never executes without explicit confirmation", async () => {
  SiteActions.store = new TaxiDeskStore();
  SiteActions.setController(null);

  const siteRegistry = buildSiteRegistry();
  const bridgeRegistry = buildBridgeRegistry();
  const ref = (name) => `${TAXI_SCOPE.base}/${TAXI_SCOPE.network}#${name}`;

  // Bridge read actions return public-safe data
  const deskPlan = bridgeRegistry.prepare({ kind: "action", action: ref("get_desk_info"), arguments: {} });
  const deskRes = await bridgeRegistry.execute(deskPlan, () => true, "test-desk");
  assert.equal(deskRes[0].status, "succeeded");
  assert.equal(deskRes[0].result.partnerId, "taxi");
  assert.equal(deskRes[0].result.claimBaseUrl, "http://127.0.0.1:8084/#track-claim");

  const searchPlan = bridgeRegistry.prepare({
    kind: "action",
    action: ref("search_found_items"),
    arguments: { query: "yellow folding umbrella", category: "accessories" },
  });
  const searchRes = await bridgeRegistry.execute(searchPlan, () => true, "test-search");
  assert.equal(searchRes[0].status, "succeeded");
  assert.equal(searchRes[0].result.ok, true);
  assert.equal(searchRes[0].result.totalMatches, 1);
  assert.equal(searchRes[0].result.matches[0].id, "TAX-2026-0501");

  // Local check_claim_status
  const statusPlan = siteRegistry.prepare({
    kind: "action",
    action: ref("check_claim_status"),
    arguments: { reference: "TAX-2026-0501" },
  });
  const statusRes = await siteRegistry.execute(statusPlan, () => true, "test-status");
  assert.equal(statusRes[0].status, "succeeded");
  assert.equal(statusRes[0].result.ok, true);
  assert.equal(statusRes[0].result.kind, "item");

  // Local submit_lost_report: declined confirmation creates zero reports
  const reportArgs = {
    category: "bags",
    description: "Charcoal commuter messenger bag left in rear trunk",
    location: "Central Rail Station Rank",
    date: "2026-12-13",
  };
  const reportPlan = siteRegistry.prepare({
    kind: "action",
    action: ref("submit_lost_report"),
    arguments: reportArgs,
  });
  const declined = await siteRegistry.execute(reportPlan, () => false, "test-decline");
  assert.equal(declined, null);
  assert.equal(SiteActions.store.reports.size, 0);

  // Explicit confirmation creates one simulated in-memory report
  const confirmed = await siteRegistry.execute(reportPlan, () => true, "test-confirm");
  assert.equal(confirmed[0].status, "succeeded");
  assert.equal(confirmed[0].result.ok, true);
  assert.equal(confirmed[0].result.report.isSimulatedDemo, true);
  assert.equal(SiteActions.store.reports.size, 1);
});

test("Deterministic Taxi bridge guard rejects empty and context-only queries while preserving specific-category bridge search", async () => {
  const bridgeRegistry = buildBridgeRegistry();
  const ref = `${TAXI_SCOPE.base}/${TAXI_SCOPE.network}#search_found_items`;

  const bridgeEntry = [...bridgeRegistry.entries.values()].find((e) => e.name === "search_found_items");
  assert.doesNotMatch(bridgeEntry.inputSchema.properties.query.description, /omit to browse all/i);
  assert.doesNotMatch(bridgeEntry.inputSchema.properties.query.description, /folding umbrella/i);

  const rejectedInputs = [
    {},
    { query: "" },
    { query: "   ", category: "all" },
    { query: "taxi last night" },
    { query: "left something in a cab yesterday" },
    { query: "forgot something during my ride 2026-12-18" },
  ];
  for (const args of rejectedInputs) {
    const plan = bridgeRegistry.prepare({ kind: "action", action: ref, arguments: args });
    const res = await bridgeRegistry.execute(plan, () => true, "taxi-bridge-reject");
    assert.equal(res[0].status, "succeeded");
    assert.equal(res[0].result.ok, false, `Expected Taxi bridge rejection for ${JSON.stringify(args)}`);
    assert.equal(res[0].result.field, "query");
  }

  const catPlan = bridgeRegistry.prepare({ kind: "action", action: ref, arguments: { category: "documents" } });
  const catRes = await bridgeRegistry.execute(catPlan, () => true, "taxi-bridge-cat");
  assert.equal(catRes[0].result.ok, true);
  assert.ok(catRes[0].result.totalMatches >= 1);
});
