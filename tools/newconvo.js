import { createTextResponse } from "../utils/response.js";

export async function handleNewConvo() {
  const instructions = `Generate a comprehensive prompt that captures all accumulated context from this conversation. 

**CRITICAL FORMATTING REQUIREMENT:**
- Output ONLY plain text with NO markdown code blocks, NO triple backticks, NO special formatting
- Do NOT wrap the prompt in any kind of code fence or formatting container
- The entire response should be plain text that can be directly copy-pasted into a new conversation
- Use simple formatting: plain paragraphs, bullet points with dashes, and section headers with ## symbols
- If you need to reference code, use inline backticks for small snippets, NOT code blocks

The prompt should:

1. Summarize what we've been working on in this conversation
2. Include the current state of the project/codebase
3. Document any decisions made, approaches taken, or issues encountered
4. Note any incomplete tasks or next steps
5. Include relevant file paths, code snippets (inline only), or configurations that are important
6. Be concise but complete enough to seamlessly continue the work in a new conversation

BE CONCISE.

**REMINDER: Output as continuous plain text with simple markdown. NO code blocks that would break up the response in the chat interface.**`;


  return createTextResponse(instructions);
}

