import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProofResponse } from "../../lib/types.ts";
import {
  idbAppendTurn,
  idbCreateConversation,
  idbGetConversationForWorkspace,
  idbListMessages,
} from "./idb-store.ts";

function makeProof(q: string): ProofResponse {
  return {
    question_id: `q_${Math.random()}`,
    question: q,
    as_of_date: null,
    answer: 1,
    confidence: 1,
    status: "answered",
    vote_groups: [],
    winning_proof: null,
    alternative_proofs: [],
    applied_rules: [],
    trap_warnings: [],
    thinking: null,
    elapsed_ms: 1,
    llm_calls_used: 1,
    mode: "fast",
  };
}

describe("idb-store ownership & atomic seq ordering", () => {
  it("rejects cross-workspace conversation_id writes", async () => {
    const conv = await idbCreateConversation("ws_alpha", "Alpha thread");
    assert.equal(
      await idbGetConversationForWorkspace("ws_beta", conv.id),
      null,
    );

    await assert.rejects(
      () =>
        idbAppendTurn({
          workspaceId: "ws_beta",
          conversationId: conv.id,
          question: "Should fail",
          mode: "fast",
          asOfDate: null,
          proof: makeProof("Should fail"),
        }),
      /does not belong to workspace/i,
    );

    const after = await idbListMessages(conv.id);
    assert.equal(after?.messages.length, 0);
  });

  it("allocates strictly unique monotonic seq across concurrent appends", async () => {
    const conv = await idbCreateConversation("ws_race", "Race thread");
    await Promise.all([
      idbAppendTurn({
        workspaceId: "ws_race",
        conversationId: conv.id,
        question: "Turn A",
        mode: "fast",
        asOfDate: null,
        proof: makeProof("Turn A"),
      }),
      idbAppendTurn({
        workspaceId: "ws_race",
        conversationId: conv.id,
        question: "Turn B",
        mode: "fast",
        asOfDate: null,
        proof: makeProof("Turn B"),
      }),
    ]);

    const res = await idbListMessages(conv.id);
    assert.ok(res);
    assert.deepEqual(
      res.messages.map((m) => m.seq),
      [1, 2, 3, 4],
    );
    assert.equal(res.conversation.message_count, 4);
  });
});
