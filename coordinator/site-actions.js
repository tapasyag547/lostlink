// Registers LostLink Coordinator's local-only operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Imports App from "./js/app.js" using the exact same URL as index.html so the
// assistant and page UI share one CoordinatorPage instance and state.
import { App } from "./js/app.js";
import {
  getPartners,
  PARTNER_STATUSES,
  rankMatches,
  VALID_CATEGORIES,
} from "./js/coordinator-data.js";

/**
 * Describes the LostLink Coordinator's three local-only website actions:
 *   1. get_coordinator_state (read)
 *   2. save_lost_report (irreversible — requires explicit visitor confirmation)
 *   3. rank_matches (write — reversible UI panel update for Partner Status & Ranked Results)
 *
 * All actions are local-only (never exposed over a partner bridge) and return
 * structured { ok: false, field, reason } refusals instead of throwing.
 */
class SiteActions {
  /**
   * Register all three local-only Coordinator actions with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getCoordinatorStateAction());
    actions.register(SiteActions.saveLostReportAction());
    actions.register(SiteActions.rankMatchesAction());
  }

  /**
   * Describe the read action returning today's date, canonical partner metadata/links,
   * active in-memory report, and demo disclaimer.
   *
   * :return: The action definition.
   */
  static getCoordinatorStateAction() {
    return {
      name: "get_coordinator_state",
      description: "Read today's date, the four demo partner desks with URLs, active tab report, and demo notice. Call first when resolving relative dates (e.g. 'yesterday') or answering about partner links.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getCoordinatorState,
    };
  }

  /**
   * Return a fresh copy of the Coordinator state.
   *
   * :return: Plain JSON state object.
   */
  static getCoordinatorState() {
    if (App.page) {
      return App.page.getState();
    }
    return {
      today: new Date().toISOString().slice(0, 10),
      partners: getPartners(),
      demoDisclaimer:
        "LostLink Coordinator currently connects to two active fictional demo partners (Airport and Hotel); Taxi and Mall are planned integrations. No real-world organizations or live databases are connected.",
    };
  }

  /**
   * Describe the reversible write action that saves the visitor's lost-item report in tab memory.
   *
   * :return: The action definition.
   */
  static saveLostReportAction() {
    return {
      name: "save_lost_report",
      description: "Save a lost-item report in tab memory ONLY when the visitor explicitly asks to save or submit a report. Never call during a normal search. No PII; browser asks visitor to confirm.",
      // "irreversible" ensures the runtime requires explicit visitor confirmation before saving.
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["category", "description"],
        properties: {
          category: {
            type: "string",
            enum: [...VALID_CATEGORIES],
            description: "Item category.",
          },
          description: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            description: "General exterior description (no PII).",
          },
          color: {
            type: "string",
            maxLength: 40,
            description: "Primary color. Omit if unknown.",
          },
          dateLost: {
            type: "string",
            format: "date",
            description: "Approximate date lost (YYYY-MM-DD). Omit if unknown.",
          },
          keywords: {
            type: "array",
            maxItems: 10,
            items: {
              type: "string",
              maxLength: 40,
            },
            description: "Short search keywords. Omit if unknown.",
          },
          locationHints: {
            type: "array",
            maxItems: 6,
            items: {
              type: "string",
              maxLength: 80,
            },
            description: "Location hints (e.g. Terminal 2). Omit if unknown.",
          },
        },
      },
      execute: SiteActions.saveLostReport,
    };
  }

  /**
   * Validate and store the lost-item report through App.page.
   *
   * :param args: Validated report fields.
   * :return: Saved report receipt or { ok: false, field, reason }.
   */
  static saveLostReport(args) {
    if (!App.page) {
      return {
        ok: false,
        field: "category",
        reason: "The Coordinator page is not initialized in this browser tab.",
      };
    }
    return App.page.saveLostReport(args);
  }

  /**
   * Describe the deterministic read action that ranks candidate matches returned by partners.
   * Rejects any LLM-supplied score/confidence fields via additionalProperties: false.
   *
   * :return: The action definition.
   */
  static rankMatchesAction() {
    return {
      name: "rank_matches",
      description: "Call after partner searches to deterministically rank matches (0–100 score, reasons, verified claimUrl), normalize all 4 partner statuses, and update the page results panels. Never invent scores.",
      // Updating visible results panels is a reversible page-local write (no external side effects).
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["report", "partnerResults"],
        properties: {
          report: {
            type: "object",
            additionalProperties: false,
            required: ["category", "description"],
            description: "Lost-item report (no PII).",
            properties: {
              category: {
                type: "string",
                enum: [...VALID_CATEGORIES],
                description: "Category.",
              },
              description: {
                type: "string",
                minLength: 1,
                maxLength: 500,
                description: "Verbatim user-provided item description preserving all colors, materials, accessories, and distinguishing clues (no PII). Do not paraphrase or drop details.",
              },
              color: {
                type: "string",
                maxLength: 40,
                description: "Primary color. Omit if unknown.",
              },
              dateLost: {
                type: "string",
                format: "date",
                description: "Date lost (YYYY-MM-DD). Omit if unknown.",
              },
              keywords: {
                type: "array",
                maxItems: 10,
                items: { type: "string", maxLength: 40 },
                description: "Optional normalized/typo-corrected search terms separate from original description. Omit if unknown.",
              },
              locationHints: {
                type: "array",
                maxItems: 6,
                items: { type: "string", maxLength: 80 },
                description: "Location hints. Omit if unknown.",
              },
            },
          },
          partnerResults: {
            type: "array",
            maxItems: 4,
            description: "Per-partner outcomes and candidate matches.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["partnerId", "status"],
              properties: {
                partnerId: {
                  type: "string",
                  enum: ["airport", "hotel", "taxi", "mall"],
                  description: "Partner id.",
                },
                status: {
                  type: "string",
                  enum: [...PARTNER_STATUSES],
                  description: "Partner status.",
                },
                reason: {
                  type: "string",
                  maxLength: 240,
                  description: "Failure or decline reason.",
                },
                matches: {
                  type: "array",
                  maxItems: 20,
                  description: "Redacted candidate items.",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["itemRef", "title"],
                    properties: {
                      itemRef: {
                        type: "string",
                        minLength: 1,
                        maxLength: 40,
                        description: "Exact item ID from partner.",
                      },
                      title: {
                        type: "string",
                        minLength: 1,
                        maxLength: 140,
                        description: "Exact item title from partner.",
                      },
                      category: {
                        type: "string",
                        enum: [...VALID_CATEGORIES],
                        description: "Exact category from partner.",
                      },
                      description: {
                        type: "string",
                        maxLength: 400,
                        description: "Exact verbatim public description from partner; do not paraphrase.",
                      },
                      color: {
                        type: "string",
                        maxLength: 40,
                        description: "Color if explicitly returned by partner. Omit if absent.",
                      },
                      location: {
                        type: "string",
                        maxLength: 140,
                        description: "Exact location from partner.",
                      },
                      dateFound: {
                        type: "string",
                        format: "date",
                        description: "Exact dateFound (YYYY-MM-DD) from partner.",
                      },
                      claimUrl: {
                        type: "string",
                        maxLength: 300,
                        description: "Exact claimUrl from partner.",
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      execute: SiteActions.rankMatches,
    };
  }

  /**
   * Run deterministic ranking over untrusted partner results and update the
   * visible Coordinator Partner Status and Ranked Results panels when mounted.
   *
   * :param args: Validated { report, partnerResults }.
   * :return: Deterministic rankedMatches and normalized partnerStatuses.
   */
  static rankMatches(args) {
    if (App.page) {
      return App.page.rankPartnerResults(args.report, args.partnerResults);
    }
    return rankMatches(args.report, args.partnerResults);
  }
}

export const registerActions = SiteActions.registerActions;
