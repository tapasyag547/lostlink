import {
  getPartners,
  rankMatches,
  validateLostReport,
} from "./coordinator-data.js";

const MATCH_TYPE_LABELS = Object.freeze({
  exact: "Exact Match",
  strong_partial: "Strong Partial Match",
  plausible_with_conflicts: "Possible Match · Conflicts",
  weak_partial: "Weak Partial Match",
});

const STATUS_LABELS = Object.freeze({
  matched: "Matched",
  no_match: "No Matches",
  declined: "Declined by User",
  not_contacted: "Not Contacted",
  unreachable: "Unreachable",
  error: "Error",
});

/**
 * DOM controller for the LostLink Coordinator website.
 *
 * Uses createElement and textContent exclusively (never innerHTML with dynamic
 * partner data) and delegates all validation, partner registry lookups, and
 * deterministic ranking to js/coordinator-data.js.
 */
export class CoordinatorPage {
  /**
   * Create the Coordinator page controller.
   *
   * :param doc: the page's document (may be null in headless Node tests)
   * :param store: CoordinatorStore instance
   */
  constructor(doc, store) {
    this.doc = doc;
    this.store = store;
  }

  /**
   * Connect form handlers and render the initial partner cards and empty results state.
   */
  start() {
    this.bindReportForm();
    this.renderPartnerStatuses(this.defaultPartnerStatuses());
    this.renderRankedResults([]);
  }

  /**
   * Build initial not_contacted status entries for all four approved partners.
   */
  defaultPartnerStatuses() {
    return getPartners().map((p) => ({
      partnerId: p.id,
      partnerName: p.name,
      websiteUrl: p.websiteUrl,
      status: "not_contacted",
      matchCount: 0,
    }));
  }

  /**
   * Bind the lost-item reporting form and Reset button.
   */
  bindReportForm() {
    if (!this.doc) return;
    const form = this.byId("coordinator-report-form");
    const clearBtn = this.byId("clear-report-btn");
    if (!form) return;

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const rawLocations = this.byId("item-locations")?.value || "";
      const locationHints = rawLocations
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        category: this.byId("item-category")?.value || "",
        description: this.byId("item-description")?.value || "",
      };
      const color = (this.byId("item-color")?.value || "").trim();
      if (color) payload.color = color;
      const dateLost = (this.byId("item-date")?.value || "").trim();
      if (dateLost) payload.dateLost = dateLost;
      if (locationHints.length > 0) payload.locationHints = locationHints;

      const result = this.saveLostReport(payload);
      this.setFormStatus(
        result.ok
          ? `Report ${result.report.reportId} saved in this browser tab. Ready for consent-gated partner search.`
          : result.reason,
        result.ok
      );
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        form.reset();
        this.setFormStatus("", true);
      });
    }
  }

  /**
   * Read-only validation check for a lost-item report.
   *
   * :param args: raw report payload
   * :return: validateLostReport result
   */
  checkLostReport(args) {
    return validateLostReport(args);
  }

  /**
   * Validate and store a lost-item report in tab memory and update the summary panel.
   *
   * :param args: raw report payload
   * :return: { ok: true, report } or { ok: false, field, reason }
   */
  saveLostReport(args) {
    const result = this.store.saveLostReport(args);
    if (result.ok && this.doc) {
      this.renderSavedReport(result.report);
    }
    return result;
  }

  /**
   * Run deterministic ranking over partner results and update both partner status
   * cards and ranked match cards in the UI.
   *
   * :param reportInput: lost-item report
   * :param partnerResults: array of partner outcomes
   * :return: rankMatches result
   */
  rankPartnerResults(reportInput, partnerResults) {
    const result = this.store.rankPartnerResults(reportInput, partnerResults);
    if (result.ok && this.doc) {
      this.renderPartnerStatuses(result.partnerStatuses);
      this.renderRankedResults(result.rankedMatches, result.needsClarification ? result.clarificationHint : "");
    }
    return result;
  }

  /**
   * Run pure deterministic ranking without mutating stored UI state (for read actions).
   *
   * :param reportInput: lost-item report
   * :param partnerResults: array of partner outcomes
   * :return: rankMatches result
   */
  computeRankedMatches(reportInput, partnerResults) {
    return rankMatches(reportInput, partnerResults);
  }

  /**
   * Clear active report and ranked snapshot (used when starting a new chat session).
   */
  resetSessionState() {
    this.store.clearSessionState();
    if (!this.doc) return;
    const summary = this.byId("saved-report-summary");
    if (summary) {
      this.clearChildren(summary);
      summary.append(
        this.element("p", "No report saved yet", "summary-empty-title"),
        this.element(
          "p",
          "Complete the item details on the left to prepare your search profile for consent-gated partner discovery.",
          "summary-empty"
        )
      );
    }
    this.renderPartnerStatuses(this.defaultPartnerStatuses());
    this.renderRankedResults([]);
  }

  /**
   * Return plain JSON Coordinator state for future site-actions integration.
   *
   * :return: plain JSON state object
   */
  getState() {
    const state = {
      today: new Date().toISOString().slice(0, 10),
      partners: getPartners(),
      demoDisclaimer:
        "LostLink Coordinator currently connects to two active fictional demo partners (Airport and Hotel); Taxi and Mall are planned integrations. No real-world organizations or live databases are connected.",
    };
    if (this.store.activeReport) {
      state.activeReport = { ...this.store.activeReport };
    }
    if (this.store.lastRankedResult) {
      state.lastRankedResult = this.store.lastRankedResult;
    }
    return state;
  }

  /**
   * Update the status line below the intake form.
   */
  setFormStatus(message, ok) {
    const status = this.byId("report-form-status");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-ok", Boolean(message && ok));
    status.classList.toggle("is-error", Boolean(message && !ok));
  }

  /**
   * Render the active saved report summary safely using createElement/textContent.
   */
  renderSavedReport(report) {
    const container = this.byId("saved-report-summary");
    if (!container) return;
    this.clearChildren(container);

    const list = this.element("dl", "", "summary-dl");
    const rows = [
      ["Report ID (Demo)", report.reportId],
      ["Category", report.category],
      ["Description", report.description],
    ];
    if (report.color) rows.push(["Color", report.color]);
    if (report.dateLost) rows.push(["Approximate Date", report.dateLost]);
    if (report.locationHints?.length) rows.push(["Location Hints", report.locationHints.join(", ")]);

    for (const [label, value] of rows) {
      const wrap = this.element("div");
      wrap.append(this.element("dt", label), this.element("dd", value));
      list.append(wrap);
    }
    container.append(list);
  }

  /**
   * Render the four independent partner cards with their current search status.
   */
  renderPartnerStatuses(statuses) {
    const grid = this.byId("partner-status-grid");
    if (!grid) return;
    this.clearChildren(grid);

    const partnerCatalog = new Map(getPartners().map((p) => [p.id, p]));

    for (const entry of statuses) {
      const meta = partnerCatalog.get(entry.partnerId);
      if (!meta) continue;

      const card = this.element("article", "", "partner-card");
      card.setAttribute("data-partner-id", meta.id);

      const top = this.element("div", "", "partner-card-top");
      top.append(
        this.element("span", meta.shortName, "partner-tag"),
        this.element(
          "span",
          STATUS_LABELS[entry.status] || entry.status,
          `status-pill status-${entry.status}`
        )
      );

      const title = this.element("h3", meta.name, "partner-name");
      const coverage = this.element("p", meta.coverage, "partner-coverage");

      const footer = this.element("div", "", "partner-meta");
      footer.append(this.element("span", meta.origin, "mono"));

      if (entry.status === "matched") {
        footer.append(
          this.element("span", `${entry.matchCount} candidate match${entry.matchCount === 1 ? "" : "es"} found`)
        );
      } else if (entry.reason) {
        footer.append(this.element("p", entry.reason, "partner-reason"));
      }

      const link = this.element("a", `Visit ${meta.shortName} Desk →`, "partner-link");
      link.setAttribute("href", meta.websiteUrl);
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
      footer.append(link);

      card.append(top, title, coverage, footer);
      grid.append(card);
    }
  }

  /**
   * Render deterministically ranked match cards or a clear empty state.
   */
  renderRankedResults(matches, clarificationHint = "") {
    const container = this.byId("ranked-results-list");
    if (!container) return;
    this.clearChildren(container);

    if (clarificationHint) {
      const hintBox = this.element("div", "", "clarification-banner");
      hintBox.setAttribute("role", "status");
      hintBox.append(
        this.element("strong", "Clarification recommended: "),
        this.element("span", clarificationHint)
      );
      container.append(hintBox);
    }

    if (!Array.isArray(matches) || matches.length === 0) {
      const empty = this.element("div", "", "results-empty");
      empty.append(
        this.element("h3", "Your search results will appear here."),
        this.element(
          "p",
          "Save a lost-item report above. Once partner desks are queried with your consent, candidate matches will appear here ranked deterministically with scores, explanations, and direct partner claim links."
        )
      );
      container.append(empty);
      return;
    }

    for (const match of matches) {
      const card = this.element("article", "", "match-card");

      // Score & confidence column
      const scoreBox = this.element("div", "", "match-score-box");
      scoreBox.append(
        this.element("span", `RANK #${match.rank}`, "match-rank"),
        this.element("span", `${match.score}`, "match-score"),
        this.element("span", `${match.confidence} confidence`, `confidence-badge confidence-${match.confidence}`)
      );
      if (match.matchType) {
        scoreBox.append(
          this.element(
            "span",
            MATCH_TYPE_LABELS[match.matchType] || match.matchType,
            `match-type-badge match-type-${match.matchType}`
          )
        );
      }

      // Details & match reasons column
      const body = this.element("div", "", "match-body");
      body.append(
        this.element("p", `${match.partnerName} · ${match.itemRef}`, "match-partner"),
        this.element("h3", match.title, "match-title")
      );

      if (match.description) {
        body.append(this.element("p", match.description, "match-description"));
      }

      const metaParts = [];
      if (match.location) metaParts.push(match.location);
      if (match.dateFound) metaParts.push(`Found ${match.dateFound}`);
      if (metaParts.length > 0) {
        body.append(this.element("p", metaParts.join(" · "), "match-meta-line"));
      }

      const reasonsList = this.element("ul", "", "match-reasons");
      for (const reason of match.matchReasons || []) {
        reasonsList.append(this.element("li", reason));
      }
      body.append(reasonsList);

      if (Array.isArray(match.conflicts) && match.conflicts.length > 0) {
        body.append(
          this.element("p", `Conflicting details: ${match.conflicts.join("; ")}`, "match-conflict-note")
        );
      }

      if (Array.isArray(match.unconfirmedDetails) && match.unconfirmedDetails.length > 0) {
        body.append(
          this.element("p", `Unconfirmed details: ${match.unconfirmedDetails.join(", ")}`, "match-unconfirmed-note")
        );
      }

      // Partner-specific claim handoff column
      const actionBox = this.element("div", "", "match-action");
      const claimLink = this.element("a", "Open Partner Claim Desk →", "btn btn-lime");
      claimLink.setAttribute("href", match.claimUrl);
      claimLink.setAttribute("target", "_blank");
      claimLink.setAttribute("rel", "noopener noreferrer");

      const handoffNote = this.element(
        "span",
        "Simulated claim verification happens on the partner's website.",
        "match-handoff-note"
      );
      actionBox.append(claimLink, handoffNote);

      card.append(scoreBox, body, actionBox);
      container.append(card);
    }
  }

  clearChildren(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  byId(id) {
    return this.doc ? this.doc.getElementById(id) : null;
  }

  element(tag, text = "", className = "") {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
}
