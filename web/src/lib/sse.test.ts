import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAskStreamFrame, readSseStream, type SseFrame } from "./sse.ts";

function makeChunkedStream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(chunks[i]);
        i += 1;
      } else {
        controller.close();
      }
    },
  });
}

describe("readSseStream", () => {
  it("handles split multi-byte Vietnamese UTF-8 characters and CRLF delimiters", async () => {
    const encoder = new TextEncoder();
    const raw =
      ": heartbeat\r\n\r\n" +
      'event: rewrite\r\ndata: {"original_question":"Còn đã xong?","resolved_question":"Có bao nhiêu đơn hàng đã xong?","rewritten":true,"llm_calls_used":1}\r\n\r\n' +
      'event: wave_start\ndata: {"wave":1,"target_samples":2,"thinking":false,"llm_calls_used":1}\n\n';
    const bytes = encoder.encode(raw);
    // Slice aggressively in 7-byte chunks to split multi-byte UTF-8 sequences
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 7) {
      chunks.push(bytes.slice(i, i + 7));
    }

    const frames: SseFrame[] = [];
    await readSseStream(makeChunkedStream(chunks), (frame) => {
      frames.push(frame);
    });

    assert.equal(frames.length, 2);
    const ev0 = parseAskStreamFrame(frames[0]);
    assert.ok(ev0 && ev0.event === "rewrite");
    assert.equal(ev0.data.resolved_question, "Có bao nhiêu đơn hàng đã xong?");
    assert.equal(ev0.data.rewritten, true);

    const ev1 = parseAskStreamFrame(frames[1]);
    assert.ok(ev1 && ev1.event === "wave_start");
    assert.equal(ev1.data.wave, 1);
    assert.equal(ev1.data.target_samples, 2);
  });

  it("parses all 6 Stage 1 event types and flushes trailing frame at EOF", async () => {
    const encoder = new TextEncoder();
    const raw = [
      'event: sample_done\ndata: {"wave":1,"sample_index":0,"repaired":false,"ok":true,"elapsed_ms":6.4,"error":null,"answer_type":"number","answer_preview":42,"sql_preview":"SELECT 42"}',
      'event: vote_update\ndata: {"wave":1,"early_stop":true,"total_samples":2,"valid_samples":2,"confidence":1,"leading_type":"number","leading_answer":42,"vote_groups":[]}',
      'event: final\ndata: {"question_id":"q1","question":"?","as_of_date":null,"answer":42,"confidence":1,"status":"answered","vote_groups":[],"winning_proof":null,"alternative_proofs":[],"applied_rules":[],"trap_warnings":[],"thinking":null,"elapsed_ms":12,"llm_calls_used":2,"mode":"fast"}',
      'event: error\ndata: {"code":"llm_error","detail":"upstream 502","status_code":502}',
    ].join("\n\n");

    const frames: SseFrame[] = [];
    await readSseStream(makeChunkedStream([encoder.encode(raw)]), (f) =>
      frames.push(f),
    );
    const events = frames.map(parseAskStreamFrame).filter(Boolean);
    assert.deepEqual(
      events.map((e) => e?.event),
      ["sample_done", "vote_update", "final", "error"],
    );
  });

  it("ignores malformed JSON and unknown events safely", () => {
    assert.equal(parseAskStreamFrame({ event: "final", data: "{bad" }), null);
    assert.equal(
      parseAskStreamFrame({ event: "unknown", data: '{"ok":true}' }),
      null,
    );
  });

  it("stops cleanly when AbortSignal fires", async () => {
    const encoder = new TextEncoder();
    const ac = new AbortController();
    const frames: SseFrame[] = [];
    const stream = makeChunkedStream([
      encoder.encode(
        'event: wave_start\ndata: {"wave":1,"target_samples":2,"thinking":false,"llm_calls_used":0}\n\n',
      ),
      encoder.encode(
        'event: wave_start\ndata: {"wave":2,"target_samples":2,"thinking":true,"llm_calls_used":2}\n\n',
      ),
    ]);
    await readSseStream(
      stream,
      (frame) => {
        frames.push(frame);
        ac.abort();
      },
      ac.signal,
    );
    assert.equal(frames.length, 1);
  });
});
