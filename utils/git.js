import { join, dirname, resolve } from "path";
import { existsSync } from "fs";
import { readFile } from "fs/promises";

export async function findGitRoot(startPath) {
  let currentPath = resolve(startPath);

  while (true) {
    const gitPath = join(currentPath, '.git');
    if (existsSync(gitPath)) {
      return currentPath;
    }
    const parent = dirname(currentPath);
    if (parent === currentPath) break;
    currentPath = parent;
  }
  return null;
}

export async function getCodeContext(filePath, lineNumber, contextLines = 7) {
  try {
    const content = await readFile(filePath, "utf-8");
    const lines = content.split("\n");
    const startLine = Math.max(0, lineNumber - contextLines - 1);
    const endLine = Math.min(lines.length, lineNumber + contextLines);
    const context = lines.slice(startLine, endLine);

    return {
      lines: context,
      startLine: startLine + 1,
      endLine: endLine,
    };
  } catch (error) {
    return null;
  }
}

