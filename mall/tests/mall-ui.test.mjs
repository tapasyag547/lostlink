import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MallDeskStore } from "../js/mall-data.js";
import { MallPage } from "../js/mall-page.js";
import { App } from "../js/app.js";
import { AssistantMount } from "../site.js";
import { SiteActions } from "../site-actions.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

class StubNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = "";
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this.removed = false;
    this.classList = {
      toggle: () => {},
    };
  }
  get firstChild() {
    return this.children[0] || null;
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.get(k) || null;
  }
  append(...nodes) {
    for (const n of nodes) this.children.push(n);
  }
  removeChild(n) {
    const idx = this.children.indexOf(n);
    if (idx >= 0) this.children.splice(idx, 1);
  }
  remove() {
    this.removed = true;
  }
  addEventListener(event, fn) {
    this.listeners.set(event, fn);
  }
  querySelector() {
    return null;
  }
  collectText() {
    return [
      this.textContent,
      ...this.children.map((c) => (typeof c === "string" ? c : c.collectText())),
    ]
      .filter(Boolean)
      .join(" ");
  }
}

test("MallPage renders recovered items safely via createElement/textContent and supports search + filtering", () => {
  const resultsContainer = new StubNode("div");
  const reportForm = new StubNode("form");
  const fakeDoc = {
    getElementById: (id) => {
      if (id === "found-items-results") return resultsContainer;
      if (id === "report-lost-form") return reportForm;
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => new StubNode(tag),
  };

  const store = new MallDeskStore();
  const page = new MallPage(fakeDoc, store);

  // Initial browse-all renders 6 item cards
  const allRes = page.applySearch("", "all");
  assert.equal(allRes.ok, true);
  assert.equal(allRes.totalMatches, 6);
  assert.equal(resultsContainer.children.length, 6);

  // Combined search + category filter
  const filtered = page.applySearch("cinema", "electronics");
  assert.equal(filtered.ok, true);
  assert.equal(filtered.totalMatches, 1);
  assert.equal(resultsContainer.children.length, 1);
  assert.match(resultsContainer.collectText(), /MALL-2026-0605/);
  assert.match(resultsContainer.collectText(), /White wireless earbuds/);

  // No-match renders clear empty state card
  const empty = page.applySearch("purple skateboard", "all");
  assert.equal(empty.ok, true);
  assert.equal(empty.totalMatches, 0);
  assert.equal(resultsContainer.children.length, 1);
  assert.match(resultsContainer.collectText(), /No matching recovered items found/);
});

test("MallPage hydrates claim inputs from ?ref= and #track-claim?ref= URLs correctly", () => {
  const refInput = new StubNode("input");
  const itemInput = new StubNode("input");
  const fakeDoc = {
    getElementById: (id) => {
      if (id === "claim-reference-input") return refInput;
      if (id === "claim-item-id") return itemInput;
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => new StubNode(tag),
  };

  const page = new MallPage(fakeDoc, new MallDeskStore());

  // Hash-based partner handoff URL (#track-claim?ref=MALL-2026-0614) populates both fields
  const hashRef = page.hydrateClaimRefFromUrl({ search: "", hash: "#track-claim?ref=MALL-2026-0614" });
  assert.equal(hashRef, "MALL-2026-0614");
  assert.equal(refInput.value, "MALL-2026-0614");
  assert.equal(itemInput.value, "MALL-2026-0614");

  // Query-based claim receipt (?ref=CLM-WGM-4001) populates tracker without overwriting item ID with non-MALL ref
  itemInput.value = "";
  const queryRef = page.hydrateClaimRefFromUrl({ search: "?ref=CLM-WGM-4001", hash: "" });
  assert.equal(queryRef, "CLM-WGM-4001");
  assert.equal(refInput.value, "CLM-WGM-4001");
  assert.equal(itemInput.value, "");
});

test("MallPage handles local simulated claim request, status check, and report feedback without mutating on invalid input", () => {
  const store = new MallDeskStore();
  const page = new MallPage(null, store);
  SiteActions.setController(page);

  assert.equal(page.checkClaimRequest({ itemId: "MALL-9999-0000", descriptionNote: "Unknown reference" }).ok, false);
  assert.equal(store.claims.size, 0);

  const claim = page.submitClaimRequest({
    itemId: "MALL-2026-0609",
    descriptionNote: "Forest green quilted canvas tote with tan handles left near parking elevator",
  });
  assert.equal(claim.ok, true);
  assert.equal(claim.claim.status, "pending_mall_verification");
  assert.equal(page.latestClaim.claimRef, claim.claim.claimRef);

  const status = page.checkClaimStatus(claim.claim.claimRef);
  assert.equal(status.ok, true);
  assert.equal(status.stage, 2);

  SiteActions.setController(null);
});

test("AssistantMount validates submit_lost_report before confirmation dialog and enforces session isolation on New chat", () => {
  const store = new MallDeskStore();
  const page = new MallPage(null, store);
  App.page = page;

  assert.match(AssistantMount.GREETING, /Westgate Galleria Mall/);
  assert.equal(typeof AssistantMount.DIALOGS.submit_lost_report.confirm, "string");

  // Invalid report refused before dialog opens
  const invalid = AssistantMount.dialogContent({
    action: "submit_lost_report",
    origin: "http://127.0.0.1:8085",
    effect: "irreversible",
    arguments: {
      category: "bags",
      description: "short",
      location: "Level P2 Parking Deck",
      date: "2026-12-13",
    },
  });
  assert.ok(invalid.refusal);
  assert.equal(store.reports.size, 0);

  // Valid report builds structured confirmation details without mutating store
  const valid = AssistantMount.dialogContent({
    action: "submit_lost_report",
    origin: "http://127.0.0.1:8085",
    effect: "irreversible",
    arguments: {
      category: "bags",
      description: "Forest green quilted canvas tote with tan faux-leather handles",
      location: "Level P2 Parking Deck",
      date: "2026-12-13",
    },
  });
  assert.equal(valid.refusal, undefined);
  assert.equal(valid.details.Category, "bags");
  assert.equal(valid.details["Last-seen mall area"], "Level P2 Parking Deck");
  assert.equal(store.reports.size, 0);

  // Session isolation: New chat / engine.resetHistory() clears both conversation history and in-tab Mall state
  page.submitLostReport({
    category: "accessories",
    description: "Cognac leather zip wallet with gold-tone hardware",
    location: "Food Court",
    date: "2026-12-12",
  });
  page.submitClaimRequest({
    itemId: "MALL-2026-0601",
    descriptionNote: "Cognac zip-around wallet left near mezzanine cafe tables",
  });
  page.applySearch("wallet", "accessories");
  assert.equal(store.reports.size, 1);
  assert.equal(store.claims.size, 1);
  assert.ok(page.getState().latestReport);
  assert.ok(page.getState().latestClaim);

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
  assert.equal(store.reports.size, 0);
  assert.equal(store.claims.size, 0);
  assert.equal("latestReport" in page.getState(), false);
  assert.equal("latestClaim" in page.getState(), false);
  assert.equal(page.activeQuery, "");
  assert.equal(page.activeCategory, "all");
});

test("index.html includes all required Mall sections, hooks, demo notices, and module scripts", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const requiredIds = [
    'id="hero-search-input"',
    'id="found-items"',
    'id="found-items-results"',
    'id="report-lost"',
    'id="report-lost-form"',
    'id="track-claim"',
    'id="track-claim-form"',
    'id="claim-request-form"',
    'id="desk-info"',
    'id="assistant-section"',
    'id="assistant"',
    'id="assistant-status"',
    'id="agent-app"',
  ];
  for (const needle of requiredIds) {
    assert.ok(html.includes(needle), `Missing ${needle} in mall/index.html`);
  }
  assert.match(html, /Westgate Galleria Mall/);
  assert.ok(html.includes('<script type="module" src="./js/app.js"></script>'));
  assert.ok(html.includes('<script type="module" src="./site.js"></script>'));
});
