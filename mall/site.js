// Mounts the LostLink Mall Assistant inside Westgate Galleria Mall's Lost & Found page.
// Load with:
//   <script type="module" src="./site.js"></script>
// Imports App from "./js/app.js" (the exact URL index.html uses) so confirmation
// dialogs, session resets, and page controls share one App.page instance.
import { App } from "./js/app.js";

/**
 * Boots the browser runtime in the page's #assistant section and provides
 * visitor-friendly confirmation dialogs for irreversible local actions.
 */
export class AssistantMount {
  /**
   * First chat message once the visitor has a key configured.
   */
  static GREETING =
    "Welcome to Westgate Galleria Mall's fictional demo Lost & Found Guest Services desk. I can help you search recovered mall items, check Guest Services hours and coverage zones, look up simulated claim status, or log a simulated lost-item report.";

  /**
   * Confirmation dialog copy for each irreversible local action.
   */
  static DIALOGS = {
    submit_lost_report: {
      title: "Submit simulated mall lost-item report?",
      sentence:
        "This logs a fictional demo lost-item report in this browser tab's memory only. It is not sent to any real shopping mall.",
      confirm: "Submit demo report",
      decline: "Don't submit",
    },
  };

  /**
   * Boot the runtime and update #assistant-status.
   * Preserves the existing Mall page if runtime initialization fails.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const [{ boot }, { ChatFollow }] = await Promise.all([
        import("./runtime/index.js"),
        import("./chat-follow.js"),
      ]);
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      AssistantMount.bindSessionReset(booted.engine);
      ChatFollow.start(document.querySelector("#agent-app"));
      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Assistant needs a free OpenRouter, Google AI Studio, or Groq API key. Connect or add it in AI model settings below."
          : "Guest services assistant connected to this page (fictional demo mall).";
      }
      if (needsKey) {
        AssistantMount.showKeySetupMessage();
      } else {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent = "The guest services assistant could not load. You can still use the Westgate Galleria Mall Lost & Found page directly.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Wrap engine.resetHistory() so clicking New chat clears both conversation history
   * and any active in-tab Mall reports/claims/search state without modifying official
   * runtime files.
   *
   * :param engine: The runtime's engine instance.
   */
  static bindSessionReset(engine) {
    if (!engine || typeof engine.resetHistory !== "function") return;
    const originalReset = engine.resetHistory.bind(engine);
    engine.resetHistory = () => {
      originalReset();
      App.page?.resetSessionState?.();
    };
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Replace the pre-key setup prompt so it references OpenRouter, Google AI Studio, and Groq.
   */
  static showKeySetupMessage() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent =
        "To start, open AI model settings below, select Connect with OpenRouter (or choose OpenRouter, Google AI Studio, or Groq to paste a free API key), and select Save and start. Your key stays in this browser.";
    }
  }

  /**
   * Ask the visitor to confirm irreversible actions before they run.
   *
   * :param items: Actions waiting for confirmation.
   * :return: True when the visitor confirms.
   * :raises Error: Refusal reason when validation fails or a DIALOGS action is bundled.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`
          );
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Delegate partner consent cards to the runtime and manage focus cleanly.
   *
   * :param info: Consent card metadata.
   * :return: "allow", "always", or "decline".
   */
  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name and focus the newest consent card title unless the visitor is typing in a page form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Build the confirmation dialog payload for one action.
   *
   * :param item: Action waiting for confirmation.
   * :return: Dialog content including refusal if validation fails.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Validate and format readable details for irreversible local actions.
   *
   * :param action: Action name.
   * :param args: Action arguments.
   * :return: Details map, {refusal: reason}, or {}.
   */
  static reviewDetails(action, args) {
    if (action === "submit_lost_report") {
      return AssistantMount.reportDetails(args);
    }
    return {};
  }

  /**
   * Validate a simulated lost-item report before opening the confirmation dialog.
   *
   * :param args: submit_lost_report arguments.
   * :return: Readable details or {refusal: reason}.
   */
  static reportDetails(args) {
    if (!App.page) {
      return { refusal: "The Mall page is not initialized in this browser tab." };
    }
    const check = App.page.checkLostReport(args);
    if (!check.ok) {
      return { refusal: check.reason };
    }
    return {
      "Category": check.reportData.category,
      "Description": check.reportData.description,
      "Last-seen mall area": check.reportData.location,
      "Approximate date": check.reportData.date,
      "Storage": "Simulated in-memory demo only (this browser tab; not sent to a real shopping mall)",
    };
  }

  /**
   * Open the accessible modal confirmation dialog.
   *
   * :param content: Dialog content from dialogContent().
   * :param resolve: Resolves true on confirm, false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Return focus to the chat input if a dialog left focus on the body.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check confirmation and reset logic.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
