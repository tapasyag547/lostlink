import { MallDeskStore } from "./mall-data.js";
import { MallPage } from "./mall-page.js";
import { SiteActions } from "../site-actions.js";

/**
 * Entry point for the Westgate Galleria Mall (Demo) Lost & Found website.
 *
 * App.page exposes the running MallPage instance and attaches it to SiteActions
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
   * :return: the running MallPage instance
   */
  static start(doc) {
    const page = new MallPage(doc, new MallDeskStore());
    page.start();
    SiteActions.setController(page);
    return page;
  }
}

if (typeof document !== "undefined") {
  App.page = App.start(document);
}
