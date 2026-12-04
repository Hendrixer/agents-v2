import { generateText, type ModelMessage } from "ai";
import { anthropic } from "@ai-sdk/anthropic";

import { SYSTEM_PROMPT } from "./system/prompt.ts";

import type { AgentCallbacks } from "../types.ts";

const MODEL_NAME = "claude-haiku-5-5";

export const runAgent = async (
  userMessage: string,
  conversationHistory: ModelMessage[],
  callbacks: AgentCallbacks,
) => {
  const { text } = await generateText({
    model: anthropic(MODEL_NAME),
    prompt: userMessage,
    system: SYSTEM_PROMPT,
  });

  console.log(text);

  return conversationHistory;
};

runAgent("Who won the 2025 nba finals?", [], {
  onToken: () => {},
  onToolCallStart: () => {},
  onToolCallEnd: () => {},
  onComplete: () => {},
  onToolApproval: async () => true,
});