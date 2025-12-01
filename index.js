import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import * as z from "zod";
import { handleCodeReview } from "./tools/codereview.js";
import { handleNitpick } from "./tools/nitpick.js";
import { handleNewConvo } from "./tools/newconvo.js";
import { handleGetPrReviewComments } from "./tools/prReview.js";

const server = new McpServer({
  name: "pr-review-assistant",
  version: "1.0.0",
});

// Tool Registrations
server.registerTool("codereview", {
  description: "Reviews changes in a diff file with focus on DRY, SOLID, elegance, and dead code",
  inputSchema: {
    fileName: z.string().describe("The name of the diff file to review (e.g., diff.txt)"),
  },
}, handleCodeReview);

server.registerTool("nitpick", {
  description: "Checks code for import conventions, specifically avoiding three-dot relative imports",
  inputSchema: {
    filePath: z.string().optional().describe("Optional file path to check. If not provided, checks all files in the workspace"),
  },
}, handleNitpick);

server.registerTool("newconvo", {
  description: "Instructs the model to provide a prompt for starting a new conversation with all relevant context",
  inputSchema: {},
}, handleNewConvo);

server.registerTool("prreview", {
  description: "Fetches PR review comments and writes them to a markdown file organized by task with threaded conversations",
  inputSchema: {
    prNumber: z.number().describe("The PR number to fetch comments from"),
    repo: z.string().optional().describe("Repository in format 'owner/repo'. If not provided, will use current git repo"),
    workspaceDir: z.string().describe("The workspace directory where the markdown file should be saved"),
  },
}, handleGetPrReviewComments);

// Main Entry Point
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
