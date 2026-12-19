import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { HotelDeskStore } from "../js/hotel-data.js";
import { HotelPage } from "../js/hotel-page.js";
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

test("HotelPage renders recovered items safely via createElement/textContent and supports search + filtering", () => {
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

  const store = new HotelDeskStore();
  const page = new HotelPage(fakeDoc, store);

  // Initial browse-all renders 6 item cards
  const allRes = page.applySearch("", "all");
  assert.equal(allRes.ok, true);
  assert.equal(allRes.totalMatches, 6);
  assert.equal(resultsContainer.children.length, 6);

  // Combined search + category filter
  const filtered = page.applySearch("lobby", "electronics");
  assert.equal(filtered.ok, true);
  assert.equal(filtered.totalMatches, 1);
  assert.equal(resultsContainer.children.length, 1);
  assert.match(resultsContainer.collectText(), /HOT-2026-0322/);
  assert.match(resultsContainer.collectText(), /Wireless earbuds/);

  // No-match renders clear empty state card
  const empty = page.applySearch("green umbrella", "all");
  assert.equal(empty.ok, true);
  assert.equal(empty.totalMatches, 0);
  assert.equal(resultsContainer.children.length, 1);
  assert.match(resultsContainer.collectText(), /No matching recovered items found/);
});

test("HotelPage handles local simulated claim request, status check, and report feedback without mutating on invalid input", () => {
  const store = new HotelDeskStore();
  const page = new HotelPage(null, store);
  SiteActions.setController(page);

  assert.equal(page.checkClaimRequest({ itemId: "HOT-9999-0000", descriptionNote: "Too unknown" }).ok, false);
  assert.equal(store.claims.size, 0);

  const claim = page.submitClaimRequest({
    itemId: "HOT-2026-0315",
    descriptionNote: "Cream canvas beach tote with striped handles left at rooftop pool",
  });
  assert.equal(claim.ok, true);
  assert.equal(claim.claim.status, "pending_hotel_verification");
  assert.equal(page.latestClaim.claimRef, claim.claim.claimRef);

  const status = page.checkClaimStatus(claim.claim.claimRef);
  assert.equal(status.ok, true);
  assert.equal(status.stage, 2);

  SiteActions.setController(null);
});

test("AssistantMount validates submit_lost_report before confirmation dialog and exposes Hotel greeting", () => {
  const store = new HotelDeskStore();
  App.page = new HotelPage(null, store);

  assert.match(AssistantMount.GREETING, /Harborview Grand Hotel/);
  assert.equal(typeof AssistantMount.DIALOGS.submit_lost_report.confirm, "string");

  // Invalid report refused before dialog opens
  const invalid = AssistantMount.dialogContent({
    action: "submit_lost_report",
    origin: "http://127.0.0.1:8083",
    effect: "irreversible",
    arguments: {
      category: "bags",
      description: "short",
      location: "Swimming Pool",
      date: "2026-12-14",
    },
  });
  assert.ok(invalid.refusal);
  assert.equal(store.reports.size, 0);

  // Valid report builds structured confirmation details without mutating store
  const valid = AssistantMount.dialogContent({
    action: "submit_lost_report",
    origin: "http://127.0.0.1:8083",
    effect: "irreversible",
    arguments: {
      category: "bags",
      description: "Cream canvas beach tote with navy-and-white striped handles",
      location: "Swimming Pool",
      date: "2026-12-14",
    },
  });
  assert.equal(valid.refusal, undefined);
  assert.equal(valid.details.Category, "bags");
  assert.equal(valid.details["Last-seen hotel area"], "Swimming Pool");
  assert.equal(store.reports.size, 0);
});

test("index.html includes all required Hotel sections, hooks, demo notices, and module scripts", () => {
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
    assert.ok(html.includes(needle), `Missing ${needle} in hotel/index.html`);
  }
  assert.ok(html.includes('<script type="module" src="./js/app.js"></script>'));
  assert.ok(html.includes('<script type="module" src="./site.js"></script>'));
});
