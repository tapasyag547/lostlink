import {
  getAllFoundItems,
  getDeskInfo,
  searchFoundItems,
} from "./airport-data.js";

/**
 * Connects lostlink/airport/index.html to the Airport Lost & Found business logic.
 *
 * Keeps DOM manipulation separate from js/airport-data.js so the underlying
 * search, desk-info, and claim functions can be reused identically by local
 * site actions and the read-only partner bridge.
 */
export class AirportPage {
  /**
   * Create the page controller.
   *
   * :param doc: the page's document
   * :param store: AirportDeskStore instance for simulated local reports and claims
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
    this.bindHeroSearch();
    this.bindCategoryShortcuts();
    this.bindFilterButtons();
    this.bindReportForm();
    this.bindClaimForm();

    // Initial dynamic render of all six fictional recovered items.
    this.applySearch("", "all");

    // Support direct claim-reference deep links such as #track-claim?ref=AIR-2026-0412.
    this.hydrateClaimRefFromUrl();
  }

  /**
   * Bind the hero search bar to live inventory search.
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
   * Bind hero category shortcut chips to the inventory filters.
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
   * Bind the category filter buttons above the Found Items grid.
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
   * Bind the Track Claim form to simulated local status lookup.
   */
  bindClaimForm() {
    const form = this.byId("track-claim-form");
    const input = this.byId("claim-reference-input");
    if (!form || !input) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = this.checkClaimStatus(input.value);
      this.renderFormFeedback(
        form,
        "claim-feedback",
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
   * Run inventory search, update filter button states, and re-render the cards.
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

    this.syncFilterButtons(this.activeCategory, result.totalMatches);
    this.renderFoundItems(result.matches);
    return result;
  }

  /**
   * Read-only validation check for a simulated local claim request.
   * Modifies no state; used before confirmation dialogs.
   *
   * :param args: { itemId, descriptionNote }
   * :return: { ok: true, item, note } or { ok: false, field, reason }
   */
  checkClaimRequest(args) {
    return this.store.validateClaimRequest(args);
  }

  /**
   * Submit a simulated local claim request (always pending Airport staff verification).
   *
   * :param args: { itemId, descriptionNote }
   * :return: simulated claim receipt or refusal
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
   *
   * :param reference: reference string
   * :return: simulated status result or refusal
   */
  checkClaimStatus(reference) {
    return this.store.checkClaimStatus(reference);
  }

  /**
   * Read-only validation check for a simulated local lost-item report.
   * Modifies no state; used by confirmation dialogs before submission.
   *
   * :param args: { category, description, location, date }
   * :return: { ok: true, reportData } or { ok: false, field, reason }
   */
  checkLostReport(args) {
    return this.store.validateLostReport(args);
  }

  /**
   * Submit a simulated local lost-item report and display feedback on the page
   * without resetting the form or moving focus.
   *
   * :param args: { category, description, location, date }
   * :return: simulated report receipt or refusal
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
          ? `Demo report ${result.report.reportRef} logged locally in memory (${result.potentialMatches.length} potential demo match${result.potentialMatches.length === 1 ? "" : "es"} in current inventory). Not connected to a real airport.`
          : result.reason,
        result.ok
      );
    }
    return result;
  }

  /**
   * Return plain JSON state for future site-actions integration.
   *
   * :return: current desk info, public inventory, and active filter state
   */
  getState() {
    return {
      deskInfo: getDeskInfo(),
      activeCategory: this.activeCategory,
      activeQuery: this.activeQuery,
      totalItems: getAllFoundItems().length,
      items: getAllFoundItems(),
      latestClaim: this.latestClaim ? { ...this.latestClaim } : undefined,
      latestReport: this.latestReport ? { ...this.latestReport } : undefined,
    };
  }

  /**
   * Render inventory cards into #found-items-results preserving the existing markup and CSS classes.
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
      const emptyCard = this.element("article", "", "item-card");
      const top = this.element("div", "", "item-card-top");
      top.append(
        this.element("span", "No Matches", "item-category"),
        this.element("span", "DEMO", "item-ref mono")
      );
      const title = this.element("h3", "No matching recovered items found", "item-title");
      const desc = this.element(
        "p",
        "Try broadening your description, clearing the search keywords, or switching to All Items. You can also log a simulated lost-item report below.",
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
        this.element("dt", "Location"),
        this.element("dd", item.location)
      );

      const dateWrap = this.element("div");
      dateWrap.append(
        this.element("dt", "Date Found"),
        this.element("dd", item.displayDate)
      );

      meta.append(locWrap, dateWrap);
      card.append(top, title, desc, meta);
      container.append(card);
    }
  }

  /**
   * Sync active class, aria-pressed, and match count badge on the category filter buttons.
   *
   * :param activeCategory: currently selected category slug
   * :param matchCount: number of items displayed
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
   * Show a non-intrusive status message below a form using existing styles.
   *
   * :param form: parent form element
   * :param id: unique element id for the feedback note
   * :param message: status text
   * :param ok: whether the operation succeeded
   */
  renderFormFeedback(form, id, message, ok) {
    let box = this.byId(id);
    if (!box) {
      box = this.element("p", "", "demo-callout-dark");
      box.id = id;
      box.setAttribute("role", "status");
      form.append(box);
    }
    box.textContent = message;
    box.style.borderLeftColor = ok ? "var(--lime-400)" : "var(--coral-400)";
  }

  /**
   * Highlight the matching stage in the Track Claim timeline preview.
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
   * Pre-fill the claim tracker if a ?ref=... parameter is present in the URL.
   */
  hydrateClaimRefFromUrl() {
    if (typeof window === "undefined" || !window.location) return;
    const searchParams = new URLSearchParams(window.location.search);
    let ref = searchParams.get("ref");
    if (!ref && window.location.hash.includes("?ref=")) {
      const hashQuery = window.location.hash.split("?")[1] || "";
      ref = new URLSearchParams(hashQuery).get("ref");
    }
    const input = this.byId("claim-reference-input");
    if (ref && input) {
      input.value = ref;
    }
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
