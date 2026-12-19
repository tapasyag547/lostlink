import { CoordinatorStore } from "./coordinator-data.js";
import { CoordinatorPage } from "./coordinator-page.js";

/**
 * Entry point for the LostLink Coordinator website.
 *
 * App.page exposes the running CoordinatorPage instance so the page UI and
 * future site-actions.js share one consistent state and ranking engine.
 */
export class App {
  /** The running Coordinator page controller, initialized in the browser. */
  static page = null;

  /**
   * Create the in-memory CoordinatorStore and connect it to the page document.
   *
   * :param doc: the page's document
   * :return: the running CoordinatorPage instance
   */
  static start(doc) {
    const page = new CoordinatorPage(doc, new CoordinatorStore());
    page.start();
    return page;
  }
}

if (typeof document !== "undefined") {
  App.page = App.start(document);
}
