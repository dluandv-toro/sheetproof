import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createTelemetryBeforeSend,
  isLocalHostname,
  sanitizeTelemetryUrl,
  shouldEnableTelemetry,
} from "./telemetry.ts";

describe("isLocalHostname", () => {
  it("recognizes loopback, empty, and local hostnames", () => {
    assert.equal(isLocalHostname(""), true);
    assert.equal(isLocalHostname("   "), true);
    assert.equal(isLocalHostname("localhost"), true);
    assert.equal(isLocalHostname("LOCALHOST"), true);
    assert.equal(isLocalHostname("127.0.0.1"), true);
    assert.equal(isLocalHostname("::1"), true);
    assert.equal(isLocalHostname("[::1]"), true);
    assert.equal(isLocalHostname("0.0.0.0"), true);
    assert.equal(isLocalHostname("dev.local"), true);
    assert.equal(isLocalHostname("app.localhost"), true);
  });

  it("allows production hostnames", () => {
    assert.equal(isLocalHostname("sheetproof-eta.vercel.app"), false);
    assert.equal(isLocalHostname("app.example.com"), false);
  });
});

describe("shouldEnableTelemetry", () => {
  it("disables telemetry outside production or on local hosts", () => {
    assert.equal(
      shouldEnableTelemetry(false, "sheetproof-eta.vercel.app"),
      false,
    );
    assert.equal(shouldEnableTelemetry(true, "127.0.0.1"), false);
    assert.equal(shouldEnableTelemetry(true, "localhost"), false);
    assert.equal(shouldEnableTelemetry(true, "preview.local"), false);
  });

  it("enables telemetry on production non-local hosts", () => {
    assert.equal(
      shouldEnableTelemetry(true, "sheetproof-eta.vercel.app"),
      true,
    );
  });
});

describe("sanitizeTelemetryUrl", () => {
  it("strips query parameters and hash fragments on production URLs", () => {
    assert.equal(
      sanitizeTelemetryUrl(
        "https://sheetproof-eta.vercel.app/workspaces/demo_retail/ask?q=secret&mode=fast&c=conv_1#top",
      ),
      "https://sheetproof-eta.vercel.app/workspaces/demo_retail/ask",
    );
    assert.equal(
      sanitizeTelemetryUrl(
        "https://sheetproof-eta.vercel.app/workspaces/demo_retail/sql?sql=SELECT%20*%20FROM%20sales",
      ),
      "https://sheetproof-eta.vercel.app/workspaces/demo_retail/sql",
    );
  });

  it("preserves clean URLs without query or hash", () => {
    assert.equal(
      sanitizeTelemetryUrl("https://sheetproof-eta.vercel.app/"),
      "https://sheetproof-eta.vercel.app/",
    );
    assert.equal(
      sanitizeTelemetryUrl(
        "https://sheetproof-eta.vercel.app/workspaces/demo_retail",
      ),
      "https://sheetproof-eta.vercel.app/workspaces/demo_retail",
    );
  });

  it("drops localhost, loopback, local, invalid, and non-HTTP(S) URLs", () => {
    assert.equal(sanitizeTelemetryUrl("http://localhost:5173/ask?q=1"), null);
    assert.equal(sanitizeTelemetryUrl("http://127.0.0.1:4173/"), null);
    assert.equal(sanitizeTelemetryUrl("http://[::1]:4173/"), null);
    assert.equal(sanitizeTelemetryUrl("http://0.0.0.0:4173/"), null);
    assert.equal(sanitizeTelemetryUrl("https://myhost.local/"), null);
    assert.equal(sanitizeTelemetryUrl("not-a-url"), null);
    assert.equal(sanitizeTelemetryUrl(""), null);
    assert.equal(sanitizeTelemetryUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeTelemetryUrl("file:///etc/passwd"), null);
  });
});

describe("createTelemetryBeforeSend", () => {
  it("drops all events when isProd is false", () => {
    const beforeSend = createTelemetryBeforeSend<{
      type: string;
      url: string;
    }>(false);
    assert.equal(
      beforeSend({
        type: "pageview",
        url: "https://sheetproof-eta.vercel.app/",
      }),
      null,
    );
  });

  it("clones event with sanitized url and preserves extra fields in production", () => {
    const beforeSend = createTelemetryBeforeSend<{
      type: string;
      url: string;
    }>(true);
    const input = {
      type: "pageview",
      url: "https://sheetproof-eta.vercel.app/workspaces/demo_retail/ask?q=revenue&c=conv_1#result",
    };
    const result = beforeSend(input);
    assert.deepEqual(result, {
      type: "pageview",
      url: "https://sheetproof-eta.vercel.app/workspaces/demo_retail/ask",
    });
    assert.notEqual(result, input);
  });

  it("drops localhost and invalid URLs in production", () => {
    const beforeSend = createTelemetryBeforeSend<{ url: string }>(true);
    assert.equal(beforeSend({ url: "http://127.0.0.1:4173/?q=test" }), null);
    assert.equal(beforeSend({ url: "invalid" }), null);
  });
});
