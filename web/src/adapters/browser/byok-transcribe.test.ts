import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ByokTranscribeError,
  buildTranscribeContext,
  bytesToBase64,
  extractGeminiTranscript,
  GEMINI_TRANSCRIBE_ENDPOINT,
  GEMINI_TRANSCRIBE_MODEL,
  MAX_AUDIO_BYTES,
  normalizeAudioMime,
  redactApiKey,
  transcribeAudioWithGeminiByok,
  validateGeminiByokForDictation,
} from "./byok-transcribe.ts";

describe("byok-transcribe pure helpers", () => {
  it("normalizes audio MIME types and strips codec parameters", () => {
    assert.equal(
      normalizeAudioMime("dictate.webm", "audio/webm;codecs=opus"),
      "audio/webm",
    );
    assert.equal(normalizeAudioMime("clip.m4a", ""), "audio/mp4");
    assert.equal(normalizeAudioMime("voice.mp3", "audio/mp3"), "audio/mpeg");
    assert.equal(normalizeAudioMime("sample.wav", "audio/x-wav"), "audio/wav");
    assert.throws(
      () => normalizeAudioMime("notes.pdf", "application/pdf"),
      (err: unknown) =>
        err instanceof ByokTranscribeError && err.status === 400,
    );
  });

  it("encodes bytes to base64 safely across multi-chunk buffers", () => {
    const sample = new Uint8Array(70_000);
    for (let i = 0; i < sample.length; i += 1) {
      sample[i] = i % 251;
    }
    const encoded = bytesToBase64(sample);
    assert.equal(encoded, Buffer.from(sample).toString("base64"));
  });

  it("builds concise Vietnamese retail schema context capped at 400 chars", () => {
    const ctx = buildTranscribeContext([
      {
        name: "sales",
        columns: [
          { name: "__source_file" },
          { name: "Ngày" },
          { name: "Trạng thái" },
          { name: "Thành tiền" },
        ],
      },
      { name: "sales__excluded", columns: [{ name: "raw_row" }] },
      { name: "calendar", columns: [{ name: "date" }] },
    ]);
    assert.equal(ctx, "Bảng: sales; Cột: Ngày, Trạng thái, Thành tiền");

    const hugeCtx = buildTranscribeContext([
      {
        name: "bang_ban_hang_tong_hop_chi_nhanh_1",
        columns: Array.from({ length: 30 }, (_, i) => ({
          name: `cot_thong_tin_chi_tiet_so_${i + 1}`,
        })),
      },
    ]);
    assert.ok(hugeCtx.length <= 400);
    assert.ok(hugeCtx.endsWith("…"));
  });

  it("extracts transcript text cleanly and strips wrapping quotes", () => {
    assert.equal(
      extractGeminiTranscript({
        candidates: [
          {
            content: {
              parts: [{ text: '  "Tổng doanh thu tháng 6?"  ' }],
            },
          },
        ],
      }),
      "Tổng doanh thu tháng 6?",
    );
    assert.equal(extractGeminiTranscript({ candidates: [] }), "");
    assert.equal(extractGeminiTranscript(null), "");
  });

  it("validates Gemini preset and API key strictly", () => {
    assert.equal(
      validateGeminiByokForDictation({
        preset: "gemini",
        apiKey: "  AIzaTestKey1234567890  ",
      }),
      "AIzaTestKey1234567890",
    );
    assert.throws(
      () =>
        validateGeminiByokForDictation({
          preset: "openrouter",
          apiKey: "sk-or-test-1234567890",
        }),
      (err: unknown) =>
        err instanceof ByokTranscribeError &&
        err.status === 400 &&
        err.message.includes("Settings → BYOK LLM → Gemini"),
    );
    assert.throws(
      () => validateGeminiByokForDictation({ preset: "gemini", apiKey: "   " }),
      (err: unknown) =>
        err instanceof ByokTranscribeError && err.status === 400,
    );
  });

  it("redacts verbatim keys and common provider token shapes", () => {
    const key = "test-secret-gemini-key-987654";
    assert.equal(
      redactApiKey(`echo ${key} and AIzaSyD1234567890123456789`, key),
      "echo *** and ***",
    );
  });
});

describe("transcribeAudioWithGeminiByok", () => {
  it("sends key via x-goog-api-key header only, strips codecs, and includes schema context", async () => {
    const fakeKey = "AIzaMockSecretKey00000012345";
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: {
      contents?: Array<{
        parts?: Array<{
          text?: string;
          inlineData?: { mimeType?: string; data?: string };
        }>;
      }>;
    } = {};

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = Object.fromEntries(
        new Headers(init?.headers).entries(),
      );
      capturedBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "Có bao nhiêu đơn hàng Hoàn thành?" }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], {
      type: "audio/webm;codecs=opus",
    });
    const res = await transcribeAudioWithGeminiByok({
      audioBlob: blob,
      filename: "dictate.webm",
      apiKey: fakeKey,
      tables: [
        {
          name: "sales",
          columns: [{ name: "Trạng thái" }, { name: "Thành tiền" }],
        },
      ],
      fetchImpl: fakeFetch,
    });

    assert.equal(capturedUrl, GEMINI_TRANSCRIBE_ENDPOINT);
    assert.ok(!capturedUrl.includes("key="));
    assert.ok(!capturedUrl.includes(fakeKey));
    assert.equal(capturedHeaders["x-goog-api-key"], fakeKey);

    const parts = capturedBody.contents?.[0]?.parts ?? [];
    assert.ok(parts[0]?.text?.includes("Bảng: sales"));
    assert.equal(parts[1]?.inlineData?.mimeType, "audio/webm");
    assert.equal(parts[1]?.inlineData?.data, "AQIDBA==");
    assert.deepEqual(res, {
      text: "Có bao nhiêu đơn hàng Hoàn thành?",
      model: GEMINI_TRANSCRIBE_MODEL,
    });
  });

  it("returns empty string cleanly on silent audio response", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ candidates: [] }), { status: 200 });
    const res = await transcribeAudioWithGeminiByok({
      audioBlob: new Blob([new Uint8Array([7, 8])], { type: "audio/webm" }),
      filename: "dictate.webm",
      apiKey: "AIzaSilentTestKey12345678",
      fetchImpl: fakeFetch,
    });
    assert.deepEqual(res, { text: "", model: GEMINI_TRANSCRIBE_MODEL });
  });

  it("rejects empty blobs (400) and >8 MB blobs (413) before calling fetch", async () => {
    let called = false;
    const fakeFetch: typeof fetch = async () => {
      called = true;
      return new Response("{}", { status: 200 });
    };

    await assert.rejects(
      () =>
        transcribeAudioWithGeminiByok({
          audioBlob: new Blob([], { type: "audio/webm" }),
          apiKey: "AIzaTestKey1234567890123",
          fetchImpl: fakeFetch,
        }),
      (err: unknown) =>
        err instanceof ByokTranscribeError && err.status === 400,
    );

    const oversized = new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], {
      type: "audio/webm",
    });
    await assert.rejects(
      () =>
        transcribeAudioWithGeminiByok({
          audioBlob: oversized,
          apiKey: "AIzaTestKey1234567890123",
          fetchImpl: fakeFetch,
        }),
      (err: unknown) =>
        err instanceof ByokTranscribeError && err.status === 413,
    );
    assert.equal(called, false);
  });

  it("maps 400/401/403/429/500/timeout errors cleanly without leaking API key", async () => {
    const secret = "AIzaVerySecretDoNotLeak9999";
    const audioBlob = new Blob([new Uint8Array([1, 2])], {
      type: "audio/webm",
    });

    for (const [status, expectedStatus] of [
      [400, 400],
      [401, 401],
      [403, 403],
      [429, 429],
      [500, 502],
    ] as const) {
      const fakeFetch: typeof fetch = async () =>
        new Response(`upstream failed with key ${secret}`, { status });
      await assert.rejects(
        () =>
          transcribeAudioWithGeminiByok({
            audioBlob,
            apiKey: secret,
            fetchImpl: fakeFetch,
          }),
        (err: unknown) =>
          err instanceof ByokTranscribeError &&
          err.status === expectedStatus &&
          !err.message.includes(secret),
      );
    }

    const abortFetch: typeof fetch = async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          reject(e);
        });
      });
    await assert.rejects(
      () =>
        transcribeAudioWithGeminiByok({
          audioBlob,
          apiKey: secret,
          fetchImpl: abortFetch,
          timeoutMs: 15,
        }),
      (err: unknown) =>
        err instanceof ByokTranscribeError &&
        err.status === 504 &&
        !err.message.includes(secret),
    );
  });
});
