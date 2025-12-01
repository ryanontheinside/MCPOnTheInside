export function formatDate(dateString) {
  if (!dateString) return null;
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

export function formatCodeBlock(lines, startLine, highlightLine) {
  const formatted = lines.map((line, idx) => {
    const lineNum = startLine + idx;
    const marker = lineNum === highlightLine ? ">>>" : "   ";
    return `${marker} ${lineNum.toString().padStart(4, " ")} | ${line}`;
  }).join("\n");
  return `\`\`\`\n${formatted}\n\`\`\``;
}

