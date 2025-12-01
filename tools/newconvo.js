import { createTextResponse } from "../utils/response.js";

export async function handleNewConvo() {
  const instructions = `Generate a comprehensive prompt in a text block that captures all accumulated context from this conversation. The prompt should:

1. Summarize what we've been working on in this conversation
2. Include the current state of the project/codebase
3. Document any decisions made, approaches taken, or issues encountered
4. Note any incomplete tasks or next steps
5. Include relevant file paths, code snippets, or configurations that are important
6. Be concise but complete enough to seamlessly continue the work in a new conversation

Format the prompt as a single text block that can be copy-pasted into a new conversation to pick up exactly where we left off. The goal is to reset the context window while preserving all necessary context to continue the work.`;

  return createTextResponse(instructions);
}

