import { TaxiDeskStore } from "./taxi-data.js";
import { TaxiPage } from "./taxi-page.js";
import { SiteActions } from "../site-actions.js";

/**
 * Entry point for the MetroCab Co-op (Demo) Lost & Found website.
 *
 * App.page exposes the running TaxiPage instance and attaches it to SiteActions
 * so local UI controls, confirmation dialogs, session resets, and website actions
 * share one state.
 */
export class App {
  /** The running page controller, initialized when loaded in a browser. */
  static page = null;

  /**
   * Create the in-memory demo store, connect it to the page document, and bind
   * it as the active SiteActions controller.
   *
   * :param doc: the page's document
   * :return: the running TaxiPage instance
   */
  static start(doc) {
    const page = new TaxiPage(doc, new TaxiDeskStore());
    page.start();
    SiteActions.setController(page);
    return page;
  }
}

if (typeof document !== "undefined") {
  App.page = App.start(document);
}
