# MCP On The Inside

A collection of MCP tools for my development workflow.

## Tools

- **codereview** - Reviews diff files for DRY, SOLID, elegance, and dead code
- **nitpick** - Checks code conventions
- **newconvo** - Generates prompts to start new conversations with context
- **prreview** - Fetches PR review comments and organizes them into markdown files

## Setup

```bash
npm install
npm start
```

## MCP Configuration

Add this to your `~/.cursor/mcp.json` (or equivalent). One server exposes all tools:

```json
{
  "mcpServers": {
    "MCPOnTheInside": {
      "command": "node",
      "args": ["C:\\_dev\\projects\\MCPOnTheInside\\index.js"],
      "cwd": "C:\\_dev\\projects\\MCPOnTheInside"
    }
  }
}
```

Update the paths to match your system. The server name can be anything - all tools (codereview, nitpick, newconvo, prreview) will be available.

That's it. These are just tools I use to make my dev life easier.

