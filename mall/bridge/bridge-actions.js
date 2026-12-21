// The read-only actions Westgate Galleria Mall (Demo) shares with the
// LostLink Coordinator through its action bridge.
//
// bridge/agent-manifest.json loads this module inside a hidden iframe on this origin,
// where no Mall page DOM exists. It therefore imports pure data and search logic
// directly from ../js/mall-data.js without importing any UI or page controller.
//
// Action names and inputSchemas match site-actions.js identically so the single front
// agent's instructions work both locally and when called across origins.
import {
  getDeskInfo,
  searchFoundItems,
  VALID_CATEGORIES,
} from "../js/mall-data.js";
import { hasIdentifiableItemClue } from "../js/search-lexicon.js";

/**
 * Shares two read-only actions with the LostLink Coordinator:
 *   1. get_desk_info
 *   2. search_found_items
 *
 * Claim status lookups, lost-item report submission, and ownership claim workflows
 * are never exposed over the bridge.
 */
class BridgeActions {
  /**
   * Exact caller origin allowed to invoke these read-only bridge actions:
   * the LostLink Coordinator. Wildcard "*" permissions are intentionally forbidden.
   */
  static CALLERS = ["http://localhost:8081"];

  /**
   * Register the two read-only bridge actions with the bridge registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.getDeskInfoAction());
    actions.register(BridgeActions.searchFoundItemsAction());
  }

  /**
   * Describe the shared read-only desk information action.
   *
   * :return: The action definition.
   */
  static getDeskInfoAction() {
    return {
      name: "get_desk_info",
      description: "Read Westgate Galleria Mall's fictional demo Guest Services Lost & Found desk location, coverage zones, hours, contact info, and claim URL.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.getDeskInfo,
    };
  }

  /**
   * Return the fictional Mall Guest Services Lost & Found desk details.
   *
   * :return: Plain JSON desk metadata.
   */
  static getDeskInfo() {
    return getDeskInfo();
  }

  /**
   * Describe the shared read-only inventory search action.
   * Matches site-actions.js inputSchema identically.
   *
   * :return: The action definition.
   */
  static searchFoundItemsAction() {
    return {
      name: "search_found_items",
      description: "Search fictional demo recovered mall items by optional query and/or category. Returns redacted summaries and claim URLs only.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: {
            type: "string",
            maxLength: 200,
            description: "Identifiable item keywords, color, or mall area. Required for cross-site searches unless a specific category is set; never include dates or venue names.",
          },
          category: {
            type: "string",
            enum: ["all", ...VALID_CATEGORIES],
            description: "Category filter. Omit to search all categories.",
          },
        },
      },
      execute: BridgeActions.searchFoundItems,
    };
  }

  /**
   * Run the pure inventory search and return redacted public-safe summaries only.
   * Rejects empty, venue-only, date-only, or vague context-only cross-origin queries.
   *
   * :param args: Validated search arguments ({ query?, category? }).
   * :return: Structured public-safe search result or {ok: false, field, reason}.
   */
  static searchFoundItems(args) {
    const query = args?.query ?? "";
    const category = args?.category ?? "all";
    if (!hasIdentifiableItemClue(query, category)) {
      return {
        ok: false,
        field: "query",
        reason: "Provide at least one identifiable item clue or a specific category to search. Empty, venue-only, date-only, or vague placeholder queries cannot be searched across origins.",
      };
    }
    return searchFoundItems(query, category);
  }
}

export const registerActions = BridgeActions.registerActions;
