import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Fake keys and a fake OpenAI: the test needs no network and costs nothing
process.env.OPENAI_API_KEY = "test";
process.env.LMNR_API_KEY = "test";
process.env.LMNR_BASE_URL = "http://127.0.0.1";

const { runAgent } = await import("../src/agent/run.ts");

/** A model response, streamed, asking to write each of the given files */
function toolCallResponse(files: string[]): Response {
  const calls = files.flatMap((file, index) => {
    const item = {
      type: "function_call",
      id: `fc_${index}`,
      call_id: `call_${index}`,
      name: "writeFile",
      arguments: JSON.stringify({ path: file, content: "ciao" }),
    };
    return [
      { type: "response.output_item.added", output_index: index, item },
      {
        type: "response.output_item.done",
        output_index: index,
        item: { ...item, status: "completed" },
      },
    ];
  });
  return sse(calls);
}

function textResponse(): Response {
  const item = { type: "message", id: "msg_1" };
  return sse([
    { type: "response.output_item.added", output_index: 0, item },
    { type: "response.output_text.delta", item_id: "msg_1", delta: "ok" },
    { type: "response.output_item.done", output_index: 0, item },
  ]);
}

function sse(events: object[]): Response {
  const all = [
    {
      type: "response.created",
      response: { id: "resp_1", created_at: 0, model: "fake" },
    },
    ...events,
    {
      type: "response.completed",
      response: { usage: { input_tokens: 1, output_tokens: 1 } },
    },
  ];
  return new Response(
    all.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}

/** Ask for the files, answer each approval request, return what happened */
async function run(files: string[], answers: boolean[]) {
  const dir = await mkdtemp(path.join(tmpdir(), "approval-"));
  const paths = files.map((file) => path.join(dir, file));
  const responses = [toolCallResponse(paths), textResponse()];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => responses.shift()!;

  const existedWhenAsked: boolean[] = [];
  try {
    const messages = await runAgent("crea i file", [], {
      onToken: () => {},
      onToolCallStart: () => {},
      onToolCallEnd: () => {},
      onComplete: () => {},
      onToolApproval: async () => {
        existedWhenAsked.push(paths.some((p) => existsSync(p)));
        return answers.shift()!;
      },
    });
    return {
      existedWhenAsked,
      created: paths.map((p) => existsSync(p)),
      results: messages.filter((m) => m.role === "tool").length,
    };
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
}

test("a rejected tool is not executed", async () => {
  const outcome = await run(["a.txt"], [false]);
  assert.deepEqual(outcome.created, [false]);
  assert.equal(outcome.results, 1);
});

test("an approved tool runs only after the approval", async () => {
  const outcome = await run(["a.txt"], [true]);
  assert.deepEqual(outcome.existedWhenAsked, [false]);
  assert.deepEqual(outcome.created, [true]);
  assert.equal(outcome.results, 1);
});

test("a rejection stops the remaining calls, each still gets a result", async () => {
  const outcome = await run(["a.txt", "b.txt", "c.txt"], [false]);
  assert.deepEqual(outcome.created, [false, false, false]);
  assert.equal(outcome.existedWhenAsked.length, 1);
  assert.equal(outcome.results, 3);
});
