import { resolve } from "path";
import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { createTextResponse, createErrorResponse } from "../utils/response.js";

export async function handleNitpick({ filePath }) {
  try {
    const instructions = `Ensure these conventions are followed

1) Avoid ... (three dots) relative imports. Use .. (two dots) relative imports, and if you need to go up more than one level, use an absolute import like 'from scope.core.pipelines.krea_realtime_video... ' instead.`;

    let content = instructions;

    if (filePath) {
      const targetPath = resolve(process.cwd(), filePath);
      if (!existsSync(targetPath)) {
        throw new Error(`File not found: ${targetPath}`);
      }
      
      const fileContent = await readFile(targetPath, "utf-8");
      content += `\n\n**File to check:** ${filePath}\n\n\`\`\`\n${fileContent}\n\`\`\``;
    } else {
      content += `\n\n**Note:** Check all files in the workspace for compliance with the above convention.`;
    }

    return createTextResponse(content);
  } catch (error) {
    const errorMessage = error.message || String(error);
    return createErrorResponse(`Error in nitpick tool: ${errorMessage}`);
  }
}

