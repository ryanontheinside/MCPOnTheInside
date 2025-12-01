import { resolve, dirname, join } from "path";
import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { fileURLToPath } from "url";
import { createTextResponse, createErrorResponse } from "../utils/response.js";
import { findGitRoot } from "../utils/git.js";

export async function handleCodeReview({ fileName }) {
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    
    let filePath = resolve(process.cwd(), fileName);
    
    if (!existsSync(filePath)) {
      const gitRoot = await findGitRoot(__dirname);
      if (gitRoot) {
        filePath = resolve(gitRoot, fileName);
      }
    }
    
    if (!existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const diffContent = await readFile(filePath, "utf-8");

    const reviewInstructions = `Review the changes in ${fileName}. The diff may be large; read the whole thing. With a focus on code INTRODUCED in the diff, review the following. Are the changes

DRY?

SOLID?

Elegant?

Is there any dead code? 

Report back with your assessment

---

**Diff Content:**

\`\`\`diff
${diffContent}
\`\`\``;

    return createTextResponse(reviewInstructions);
  } catch (error) {
    const errorMessage = error.message || String(error);
    return createErrorResponse(`Error reading diff file: ${errorMessage}`);
  }
}

