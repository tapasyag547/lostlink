import {
  getAllFoundItems,
  getDeskInfo,
  searchFoundItems,
} from "./mall-data.js";

/**
 * Connects lostlink/mall/index.html to Westgate Galleria Mall (Demo) business logic.
 *
 * Uses safe DOM methods (createElement / textContent) exclusively — never innerHTML
 * with dynamic data. Keeps DOM manipulation separate from js/mall-data.js so local
 * site actions and the read-only partner bridge share identical pure logic.
 */
export class MallPage {
  /**
   * Create the Mall page controller.
   *
   * :param doc: the page's document (may be null in headless Node tests)
   * :param store: MallDeskStore instance for simulated local reports and claims
   */
  constructor(doc, store) {
    this.doc = doc;
    this.store = store;
    this.activeCategory = "all";
    this.activeQuery = "";
    this.lastSearchResult = null;
    this.latestClaim = null;
    this.latestReport = null;
  }

  /**
   * Wire event listeners and render the initial fictional inventory dynamically.
   */
  start() {
    if (!this.doc) return;
    this.bindHeroSearch();
    this.bindCategoryShortcuts();
    this.bindFilterButtons();
    this.bindReportForm();
    this.bindTrackClaimForm();
    this.bindClaimRequestForm();

    this.applySearch("", "all");
    this.hydrateClaimRefFromUrl();
  }

  /**
   * Reset in-tab session state cleanly when starting a new chat session.
   */
  resetSessionState() {
    this.store.reset();
    this.latestClaim = null;
    this.latestReport = null;
    this.applySearch("", "all");

    if (!this.doc) return;
    const heroInput = this.byId("hero-search-input");
    if (heroInput) heroInput.value = "";
    for (const feedbackId of ["report-feedback", "claim-status-feedback", "claim-request-feedback"]) {
      const node = this.byId(feedbackId);
      if (node && typeof node.remove === "function") {
        node.remove();
      }
    }
    this.updateClaimTimeline(1);
  }

  /**
   * Bind the hero search form to live inventory filtering.
   */
  bindHeroSearch() {
    const form = this.doc.querySelector(".hero-search");
    const input = this.byId("hero-search-input");
    if (!form || !input) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.applySearch(input.value, this.activeCategory);
      const section = this.byId("found-items");
      if (section && typeof section.scrollIntoView === "function") {
        section.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    input.addEventListener("input", () => {
      if (!input.value.trim() && this.activeQuery) {
        this.applySearch("", this.activeCategory);
      }
    });

    input.addEventListener("search", () => {
      this.applySearch(input.value, this.activeCategory);
    });
  }

  /**
   * Bind hero category shortcut chips to inventory filters.
   */
  bindCategoryShortcuts() {
    const chips = this.doc.querySelectorAll(".shortcut-chip[data-category]");
    for (const chip of chips) {
      chip.addEventListener("click", (event) => {
        event.preventDefault();
        const category = chip.getAttribute("data-category") || "all";
        const heroInput = this.byId("hero-search-input");
        const query = heroInput ? heroInput.value : this.activeQuery;
        this.applySearch(query, category);
        const section = this.byId("found-items");
        if (section && typeof section.scrollIntoView === "function") {
          section.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
  }

  /**
   * Bind category filter buttons above the Recovered Items grid.
   */
  bindFilterButtons() {
    const buttons = this.doc.querySelectorAll(".filter-btn[data-filter]");
    for (const button of buttons) {
      button.addEventListener("click", () => {
        const category = button.getAttribute("data-filter") || "all";
        const heroInput = this.byId("hero-search-input");
        const query = heroInput ? heroInput.value : this.activeQuery;
        this.applySearch(query, category);
      });
    }
  }

  /**
   * Bind the Report Lost Item form to simulated in-memory report logging.
   */
  bindReportForm() {
    const form = this.byId("report-lost-form");
    if (!form) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const category = this.byId("report-category")?.value || "";
      const description = this.byId("report-description")?.value || "";
      const location = this.byId("report-location")?.value || "";
      const date = this.byId("report-date")?.value || "";

      const result = this.submitLostReport({ category, description, location, date });
      if (result.ok) {
        form.reset();
      }
    });
  }

  /**
   * Bind the Track Claim status lookup form.
   */
  bindTrackClaimForm() {
    const form = this.byId("track-claim-form");
    const input = this.byId("claim-reference-input");
    if (!form || !input) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = this.checkClaimStatus(input.value);
      this.renderFormFeedback(
        form,
        "claim-status-feedback",
        result.ok
          ? `${result.reference} — ${result.statusLabel}. ${result.detail}`
          : result.reason,
        result.ok
      );
      if (result.ok) {
        this.updateClaimTimeline(result.stage);
      }
    });
  }

  /**
   * Bind the local-only Simulated Claim Request form (never exposed as an agent action).
   */
  bindClaimRequestForm() {
    const form = this.byId("claim-request-form");
    if (!form) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const itemId = this.byId("claim-item-id")?.value || "";
      const descriptionNote = this.byId("claim-description-note")?.value || "";

      const result = this.submitClaimRequest({ itemId, descriptionNote });
      this.renderFormFeedback(
        form,
        "claim-request-feedback",
        result.ok
          ? `Simulated claim ${result.claim.claimRef} submitted for ${result.claim.itemId} (${result.claim.statusLabel}). ${result.claim.nextStep}`
          : result.reason,
        result.ok
      );
      if (result.ok) {
        const refInput = this.byId("claim-reference-input");
        if (refInput) refInput.value = result.claim.claimRef;
        this.updateClaimTimeline(2);
        form.reset();
      }
    });
  }

  /**
   * Run inventory search, sync filter button states, and render item cards.
   *
   * :param query: search text
   * :param category: category filter slug
   * :return: searchFoundItems result
   */
  applySearch(query = "", category = "all") {
    const result = searchFoundItems(query, category);
    if (!result.ok) {
      return result;
    }

    this.activeQuery = (query || "").trim();
    this.activeCategory = (category || "all").trim().toLowerCase() || "all";
    this.lastSearchResult = result;

    if (this.doc) {
      this.syncFilterButtons(this.activeCategory, result.totalMatches);
      this.renderFoundItems(result.matches);
    }
    return result;
  }

  /**
   * Read-only validation check for a simulated local claim request.
   */
  checkClaimRequest(args) {
    return this.store.validateClaimRequest(args);
  }

  /**
   * Submit a simulated local claim request (always pending Mall Guest Services verification).
   */
  submitClaimRequest(args) {
    const result = this.store.submitClaimRequest(args);
    if (result.ok) {
      this.latestClaim = result.claim;
    }
    return result;
  }

  /**
   * Check a simulated claim or recovered item reference.
   */
  checkClaimStatus(reference) {
    return this.store.checkClaimStatus(reference);
  }

  /**
   * Read-only validation check for a simulated local lost-item report.
   * Used by AssistantMount confirmation dialogs before submission.
   */
  checkLostReport(args) {
    return this.store.validateLostReport(args);
  }

  /**
   * Submit a simulated local lost-item report and show page feedback.
   */
  submitLostReport(args) {
    const result = this.store.submitLostReport(args);
    if (result.ok) {
      this.latestReport = result.report;
    }
    const form = this.doc ? this.byId("report-lost-form") : null;
    if (form) {
      this.renderFormFeedback(
        form,
        "report-feedback",
        result.ok
          ? `Demo report ${result.report.reportRef} logged locally in memory (${result.potentialMatches.length} potential demo match${result.potentialMatches.length === 1 ? "" : "es"} in current inventory). Not connected to a real shopping mall.`
          : result.reason,
        result.ok
      );
    }
    return result;
  }

  /**
   * Return plain JSON snapshot of Mall page state.
   */
  getState() {
    const state = {
      deskInfo: getDeskInfo(),
      activeCategory: this.activeCategory,
      activeQuery: this.activeQuery,
      totalItems: getAllFoundItems().length,
      items: getAllFoundItems(),
    };
    if (this.latestClaim) state.latestClaim = { ...this.latestClaim };
    if (this.latestReport) state.latestReport = { ...this.latestReport };
    return state;
  }

  /**
   * Render inventory cards into #found-items-results safely via createElement/textContent.
   *
   * :param items: array of public-safe recovered item objects
   */
  renderFoundItems(items) {
    const container = this.byId("found-items-results");
    if (!container) return;

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    if (items.length === 0) {
      const emptyCard = this.element("article", "", "item-card item-card-empty");
      const top = this.element("div", "", "item-card-top");
      top.append(
        this.element("span", "No Matches", "item-category"),
        this.element("span", "DEMO", "item-ref mono")
      );
      const title = this.element("h3", "No matching recovered items found", "item-title");
      const desc = this.element(
        "p",
        "Try broadening your description, clearing search keywords, or selecting All Items. You may also log a simulated lost-item report below.",
        "item-desc"
      );
      emptyCard.append(top, title, desc);
      container.append(emptyCard);
      return;
    }

    for (const item of items) {
      const card = this.element("article", "", "item-card");
      card.setAttribute("data-category", item.category);

      const top = this.element("div", "", "item-card-top");
      top.append(
        this.element("span", item.categoryLabel, "item-category"),
        this.element("span", item.id, "item-ref mono")
      );

      const title = this.element("h3", item.title, "item-title");
      const desc = this.element("p", item.description, "item-desc");

      const meta = this.element("dl", "", "item-meta");

      const locWrap = this.element("div");
      locWrap.append(
        this.element("dt", "Mall Location"),
        this.element("dd", item.location)
      );

      const dateWrap = this.element("div");
      dateWrap.append(
        this.element("dt", "Date Found"),
        this.element("dd", item.displayDate)
      );

      meta.append(locWrap, dateWrap);

      const actions = this.element("div", "", "item-card-actions");
      const claimBtn = this.element("button", "Start Simulated Claim →", "item-claim-btn");
      claimBtn.setAttribute("type", "button");
      claimBtn.addEventListener("click", () => {
        this.prefillClaimItem(item.id);
      });
      actions.append(claimBtn);

      card.append(top, title, desc, meta, actions);
      container.append(card);
    }
  }

  /**
   * Pre-fill the local Track Claim and Simulated Claim Request inputs with a selected item ID.
   *
   * :param itemId: recovered item reference (e.g., MALL-2026-0601)
   */
  prefillClaimItem(itemId) {
    if (!this.doc) return;
    const itemInput = this.byId("claim-item-id");
    const refInput = this.byId("claim-reference-input");
    if (itemInput) itemInput.value = itemId;
    if (refInput) refInput.value = itemId;
    const section = this.byId("track-claim");
    if (section && typeof section.scrollIntoView === "function") {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (itemInput && typeof itemInput.focus === "function") {
      itemInput.focus();
    }
  }

  /**
   * Sync active class, aria-pressed, and match count badge on category filter buttons.
   */
  syncFilterButtons(activeCategory, matchCount) {
    const buttons = this.doc.querySelectorAll(".filter-btn[data-filter]");
    for (const button of buttons) {
      const filter = button.getAttribute("data-filter") || "all";
      const isActive = filter === activeCategory;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");

      const existingBadge = button.querySelector(".filter-count");
      if (isActive) {
        if (existingBadge) {
          existingBadge.textContent = String(matchCount);
        } else {
          const badge = this.element("span", String(matchCount), "filter-count");
          button.append(" ", badge);
        }
      } else if (existingBadge) {
        existingBadge.remove();
      }
    }
  }

  /**
   * Render accessible status feedback below a form without innerHTML.
   */
  renderFormFeedback(form, id, message, ok) {
    let box = this.byId(id);
    if (!box) {
      box = this.element("p", "", "form-feedback");
      box.id = id;
      box.setAttribute("role", "status");
      form.append(box);
    }
    box.textContent = message;
    box.classList.toggle("is-ok", Boolean(ok));
    box.classList.toggle("is-error", !ok);
  }

  /**
   * Highlight the matching stage in the Track Claim timeline.
   *
   * :param stage: 1, 2, or 3
   */
  updateClaimTimeline(stage) {
    const steps = this.doc.querySelectorAll(".claim-timeline .timeline-step");
    steps.forEach((step, index) => {
      const stepNum = index + 1;
      step.classList.toggle("is-done", stepNum < stage);
      step.classList.toggle("is-current", stepNum === stage);
    });
  }

  /**
   * Pre-fill the claim tracker and request form if ?ref=... is present in the URL or hash.
   *
   * :param locationObj: optional location-like object (defaults to window.location)
   * :return: extracted reference string or null
   */
  hydrateClaimRefFromUrl(locationObj = typeof window !== "undefined" ? window.location : null) {
    if (!this.doc || !locationObj) return null;
    const searchParams = new URLSearchParams(locationObj.search || "");
    let ref = searchParams.get("ref");
    const hash = locationObj.hash || "";
    if (!ref && hash.includes("?ref=")) {
      const hashQuery = hash.split("?")[1] || "";
      ref = new URLSearchParams(hashQuery).get("ref");
    }
    if (!ref) return null;
    const cleanRef = ref.trim();
    if (!cleanRef) return null;

    const refInput = this.byId("claim-reference-input");
    const itemInput = this.byId("claim-item-id");
    if (refInput) refInput.value = cleanRef;
    if (itemInput && cleanRef.toUpperCase().startsWith("MALL-")) {
      itemInput.value = cleanRef;
    }
    return cleanRef;
  }

  byId(id) {
    return this.doc.getElementById(id);
  }

  element(tag, text = "", className = "") {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
}
