import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseHocon } from "../runtime/hocon.js";
import { ActionRegistry } from "../runtime/actions.js";
import { registerActions as registerBridgeActions } from "../bridge/bridge-actions.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOTEL_SCOPE = { base: "http://127.0.0.1:8083", network: "hotel_lost_found" };

test("Hotel HOCON, manifest, links.json, and generated build artifacts are consistent", () => {
  const hocon = parseHocon(fs.readFileSync(path.join(ROOT, "hotel_lost_found.hocon"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-manifest.json"), "utf8"));
  const links = JSON.parse(fs.readFileSync(path.join(ROOT, "links.json"), "utf8"));
  const network = JSON.parse(fs.readFileSync(path.join(ROOT, "hotel_lost_found.network.json"), "utf8"));
  const agentMcp = JSON.parse(fs.readFileSync(path.join(ROOT, "agent-mcp.json"), "utf8"));
  const wellKnownLink = JSON.parse(fs.readFileSync(path.join(ROOT, ".well-known", "nsdeploy.json"), "utf8"));
  const wellKnownAgent = JSON.parse(fs.readFileSync(path.join(ROOT, ".well-known", "nsdeploy-agent.json"), "utf8"));
  const bridgeManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "bridge", "agent-manifest.json"), "utf8"));

  // Identity, model, max_steps, CRUSE off
  assert.equal(manifest.networks[0].name, "hotel_lost_found");
  assert.equal(manifest.networks[0].front_man, "hotel_lost_found_agent");
  assert.equal(hocon.llm_config.model_name, "gemini-3.8-flash");
  assert.equal(hocon.max_steps, 5);
  assert.equal("cruse" in hocon, false);
  assert.equal(manifest.llm_router.base_url, "https://generativelanguage.googleapis.com/v1beta/openai");
  assert.equal(manifest.llm_router.byok_router, "https://generativelanguage.googleapis.com/v1beta/openai");

  // Closed peer policy & static deployment
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.allowed_peers, []);
  assert.equal(manifest.deployment.mode, "static");

  // Exact metadata parity
  assert.equal(hocon.metadata.description, manifest.networks[0].description);
  assert.deepEqual(hocon.metadata.sample_queries, manifest.networks[0].sample_queries);
  assert.ok(Object.hasOwn(links.networks, "hotel_lost_found"));

  // Search-first & venue-word stripping rules present in generated network
  assert.match(network.commondefs.replacement_strings.grounding_rules, /website_search_found_items/);
  assert.match(network.commondefs.replacement_strings.grounding_rules, /Harborview/);
  assert.match(
    network.commondefs.replacement_strings.grounding_rules,
    /exact verbatim tool values—id, category, title, description, location, dateFound, and claimUrl—without paraphrasing/i
  );
  assert.match(
    network.commondefs.replacement_strings.grounding_rules,
    /do NOT run an empty-query browse-all lookup/i
  );

  // Generated discovery & bridge artifacts
  assert.equal(network.tools[0].name, "hotel_lost_found_agent");
  assert.equal(agentMcp.network, "hotel_lost_found");
  assert.equal(wellKnownLink.exports[0].network, "hotel_lost_found");
  assert.equal(wellKnownAgent.front_man, "hotel_lost_found_agent");
  assert.equal(bridgeManifest.networks[0].name, "hotel_lost_found");
  assert.equal(bridgeManifest.actions.module, "./bridge-actions.js");
  assert.equal(fs.existsSync(path.join(ROOT, "bridge", "action-bridge.html")), true);
  assert.equal(fs.existsSync(path.join(ROOT, "chat-follow.js")), true);
  assert.equal(fs.existsSync(path.join(ROOT, "runtime", "index.js")), true);
});

test("Hotel bundled runtime ActionRegistry enforces bridge discovery and exact callerOrigins", () => {
  const registry = new ActionRegistry();
  registerBridgeActions({ register: (def) => registry.register(HOTEL_SCOPE, def) });
  const entries = [...registry.entries.values()];
  assert.equal(entries.length, 2);
  for (const entry of entries) {
    assert.equal(entry.effect, "read");
    assert.equal(entry.availability, "bridge");
    assert.deepEqual(entry.callerOrigins, ["http://localhost:8081"]);
  }
});
