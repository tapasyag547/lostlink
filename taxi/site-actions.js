// Registers MetroCab Co-op (Demo) local operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps the site's pure business logic (js/taxi-data.js) or an attached
// page controller when mounted in a browser. Operations return {ok: false, field, reason}
// on refusal instead of throwing.
import {
  getDeskInfo,
  searchFoundItems,
  TaxiDeskStore,
  VALID_CATEGORIES,
} from "./js/taxi-data.js";

/**
 * Describes MetroCab Co-op (Demo) local operations as website actions.
 *
 * Read actions run without modifying page state. submit_lost_report is marked
 * "irreversible" so the runtime requires explicit visitor confirmation before executing.
 * Ownership claim submission is intentionally not registered here.
 */
export class SiteActions {
  /** Fallback in-memory store used when no browser page controller is attached. */
  static store = new TaxiDeskStore();

  /** Optional page controller attached once the Taxi UI mounts. */
  static controller = null;

  /**
   * Attach or clear the active page controller so UI and local actions share one state.
   *
   * :param controller: TaxiPage instance or null.
   */
  static setController(controller) {
    SiteActions.controller = controller || null;
  }

  /**
   * Register the four local Taxi site actions with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getDeskInfoAction());
    actions.register(SiteActions.searchFoundItemsAction());
    actions.register(SiteActions.checkClaimStatusAction());
    actions.register(SiteActions.submitLostReportAction());
  }

  /**
   * Describe the read action returning fictional Taxi Dispatch Lost & Found metadata.
   *
   * :return: The action definition.
   */
  static getDeskInfoAction() {
    return {
      name: "get_desk_info",
      description: "Read MetroCab Co-op's fictional demo Central Dispatch Lost & Found depot location, service corridors, hours, contact info, and claim URL.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getDeskInfo,
    };
  }

  /**
   * Return the fictional Taxi Dispatch Lost & Found desk details.
   *
   * :return: Plain JSON desk metadata.
   */
  static getDeskInfo() {
    return getDeskInfo();
  }

  /**
   * Describe the read action that searches fictional recovered taxi items.
   *
   * :return: The action definition.
   */
  static searchFoundItemsAction() {
    return {
      name: "search_found_items",
      description: "Search fictional demo recovered taxi items by optional query and/or category. Returns redacted summaries and claim URLs only.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: {
            type: "string",
            maxLength: 200,
            description: "Identifiable item keywords, color, or taxi route/cabin area. Required for cross-site searches unless a specific category is set; never include dates or venue names.",
          },
          category: {
            type: "string",
            enum: ["all", ...VALID_CATEGORIES],
            description: "Category filter. Omit to search all categories.",
          },
        },
      },
      execute: SiteActions.searchFoundItems,
    };
  }

  /**
   * Run the shared inventory search without altering page state.
   *
   * :param args: Validated search arguments ({ query?, category? }).
   * :return: Structured public-safe search result or {ok: false, field, reason}.
   */
  static searchFoundItems(args) {
    return searchFoundItems(args?.query, args?.category);
  }

  /**
   * Describe the read action that checks a simulated claim or recovered item reference.
   *
   * :return: The action definition.
   */
  static checkClaimStatusAction() {
    return {
      name: "check_claim_status",
      description: "Check simulated demo status for a claim reference (CLM-MTC-...) or item code (TAX-2026-...).",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["reference"],
        properties: {
          reference: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "Claim or item reference.",
          },
        },
      },
      execute: SiteActions.checkClaimStatus,
    };
  }

  /**
   * Look up a simulated claim or item reference through the attached controller or store.
   *
   * :param args: Validated arguments ({ reference }).
   * :return: Simulated status summary or {ok: false, field, reason}.
   */
  static checkClaimStatus(args) {
    const target = SiteActions.controller || SiteActions.store;
    return target.checkClaimStatus(args.reference);
  }

  /**
   * Describe the irreversible action that logs a simulated in-memory lost-item report.
   *
   * :return: The action definition.
   */
  static submitLostReportAction() {
    return {
      name: "submit_lost_report",
      description: "Submit a simulated in-memory demo lost-item report (not a real taxi service). Ask for missing fields first; no PII. Browser asks visitor to confirm.",
      // "irreversible" ensures the runtime requires explicit visitor confirmation first.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["category", "description", "location", "date"],
        properties: {
          category: {
            type: "string",
            enum: [...VALID_CATEGORIES, "other"],
            description: "Item category.",
          },
          description: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            description: "General description (no PII).",
          },
          location: {
            type: "string",
            minLength: 1,
            maxLength: 120,
            description: "Last-seen taxi route or cabin area.",
          },
          date: {
            type: "string",
            format: "date",
            description: "Approximate date (YYYY-MM-DD).",
          },
        },
      },
      execute: SiteActions.submitLostReport,
    };
  }

  /**
   * Validate and submit a simulated in-memory lost-item report.
   *
   * :param args: Validated, visitor-confirmed report arguments.
   * :return: Simulated report receipt or {ok: false, field, reason}.
   */
  static submitLostReport(args) {
    const target = SiteActions.controller || SiteActions.store;
    return target.submitLostReport(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
