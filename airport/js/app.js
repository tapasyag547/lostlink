import { AirportDeskStore } from "./airport-data.js";
import { AirportPage } from "./airport-page.js";

/**
 * Entry point for the Skyline International Airport (Demo) Lost & Found website.
 *
 * App.page exposes the running AirportPage instance so local UI controls and
 * future site actions share one consistent set of rules and state.
 */
export class App {
  /** The running page controller, initialized when loaded in a browser. */
  static page = null;

  /**
   * Create the in-memory demo store and connect it to the page document.
   *
   * :param doc: the page's document
   * :return: the running AirportPage instance
   */
  static start(doc) {
    const page = new AirportPage(doc, new AirportDeskStore());
    page.start();
    return page;
  }
}

if (typeof document !== "undefined") {
  App.page = App.start(document);
}
