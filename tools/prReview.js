import { exec } from "child_process";
import { promisify } from "util";
import { readFile, writeFile, mkdtemp, rm } from "fs/promises";
import { join, resolve, isAbsolute, normalize } from "path";
import { existsSync, statSync } from "fs";
import { tmpdir } from "os";
import { createTextResponse, createErrorResponse } from "../utils/response.js";
import { formatDate } from "../utils/formatting.js";
import { findGitRoot } from "../utils/git.js";

const execAsync = promisify(exec);

function isCommentResolved(comment) {
  if (!comment.state) {
    return false;
  }
  const state = String(comment.state).toUpperCase();
  return state === 'RESOLVED';
}

function buildCommentThreads(comments) {
  const threadMap = new Map();
  const rootComments = [];

  for (const comment of comments) {
    if (comment.in_reply_to_id) {
      if (!threadMap.has(comment.in_reply_to_id)) {
        threadMap.set(comment.in_reply_to_id, []);
      }
      threadMap.get(comment.in_reply_to_id).push(comment);
    } else {
      rootComments.push(comment);
    }
  }

  function getReplies(commentId) {
    const directReplies = threadMap.get(commentId) || [];
    const allReplies = [];
    for (const reply of directReplies) {
      allReplies.push(reply);
      allReplies.push(...getReplies(reply.id));
    }
    return allReplies;
  }

  return rootComments.map(root => ({
    root,
    replies: getReplies(root.id)
  }));
}

export async function handleGetPrReviewComments({ prNumber, repo, workspaceDir }) {
  try {
    // Validate workspaceDir is provided and not empty
    if (!workspaceDir || typeof workspaceDir !== 'string' || workspaceDir.trim() === '') {
      throw new Error(`Invalid workspaceDir parameter: ${workspaceDir}. Must be a non-empty string.`);
    }

    let repoPath = repo;
    
    // Normalize and ensure workspaceDir is an absolute path
    let repoRoot;
    if (isAbsolute(workspaceDir)) {
      repoRoot = normalize(workspaceDir);
    } else {
      // Handle relative paths - if "." is passed, try to find git root from process.cwd()
      if (workspaceDir === '.' || workspaceDir === './') {
        const cwd = process.cwd();
        const gitRoot = await findGitRoot(cwd);
        if (gitRoot) {
          repoRoot = gitRoot;
        } else {
          // Fallback to cwd if no git root found
          repoRoot = normalize(cwd);
        }
      } else {
        // Other relative paths - resolve relative to process.cwd()
        repoRoot = normalize(resolve(workspaceDir));
      }
    }

    // Validate the directory exists and is actually a directory
    if (!existsSync(repoRoot)) {
      throw new Error(`Workspace directory does not exist: ${repoRoot} (resolved from: ${workspaceDir})`);
    }
    
    const stats = statSync(repoRoot);
    if (!stats.isDirectory()) {
      throw new Error(`Workspace path is not a directory: ${repoRoot} (resolved from: ${workspaceDir})`);
    }

    if (!repoPath) {
      try {
        const { stdout: repoInfo, stderr: repoError } = await execAsync("gh repo view --json nameWithOwner -q .nameWithOwner", { cwd: repoRoot });
        if (repoError && !repoInfo) {
          throw new Error(`Failed to detect repository: ${repoError}`);
        }
        repoPath = repoInfo.trim();
        if (!repoPath) {
          throw new Error("Could not detect repository. Please provide 'repo' parameter.");
        }
      } catch (error) {
        throw new Error(`Failed to detect repository: ${error.message}. Please provide 'repo' parameter in format 'owner/repo'.`);
      }
    }

    // Fetch comprehensive PR data including metadata
    const prMetaFields = 'title,body,state,author,createdAt,updatedAt,baseRefName,headRefName,url,additions,deletions,changedFiles,comments,reviews,files';
    const prDataCommand = repo ?
      `gh pr view ${prNumber} --repo ${repoPath} --json ${prMetaFields}` :
      `gh pr view ${prNumber} --json ${prMetaFields}`;

    const { stdout: prDataOutput } = await execAsync(prDataCommand, { cwd: repoRoot });
    const prData = JSON.parse(prDataOutput);

    const files = prData.files || [];
    const fileMap = new Map();
    for (const file of files) {
      fileMap.set(file.path, file);
    }

    // Fetch reviews for summary
    let reviewsSummary = [];
    try {
      const reviewsCommand = `gh api repos/${repoPath}/pulls/${prNumber}/reviews`;
      const { stdout: reviewsOutput } = await execAsync(reviewsCommand, { cwd: repoRoot });
      if (reviewsOutput && reviewsOutput.trim()) {
        const reviews = JSON.parse(reviewsOutput);
        if (Array.isArray(reviews)) {
          const reviewerMap = new Map();
          for (const review of reviews) {
            const login = review.user?.login;
            if (login && review.state) {
              // Keep the most recent/significant review state per reviewer
              const existing = reviewerMap.get(login);
              const priority = { APPROVED: 3, CHANGES_REQUESTED: 2, COMMENTED: 1, PENDING: 0 };
              if (!existing || priority[review.state] > priority[existing.state]) {
                reviewerMap.set(login, {
                  login,
                  state: review.state,
                  submitted_at: review.submitted_at
                });
              }
            }
          }
          reviewsSummary = Array.from(reviewerMap.values());
        }
      }
    } catch (error) {
      // Continue without reviews summary
    }

    let comments = [];

    // General PR comments
    if (prData.comments && Array.isArray(prData.comments)) {
      for (const comment of prData.comments) {
        comments.push({
          id: comment.id,
          body: comment.body,
          user: comment.author,
          created_at: comment.createdAt,
          html_url: comment.url,
          path: null,
          line: null,
          diff_hunk: null,
          in_reply_to_id: null,
          type: 'pr_comment'
        });
      }
    }

    // Review body comments
    if (prData.reviews && Array.isArray(prData.reviews)) {
      for (const review of prData.reviews) {
        if (review.body && review.body.trim()) {
          comments.push({
            id: review.id,
            body: review.body,
            user: review.author,
            created_at: review.submittedAt || review.createdAt,
            html_url: null,
            path: null,
            line: null,
            diff_hunk: null,
            in_reply_to_id: null,
            type: 'review',
            state: review.state
          });
        }
      }
    }

    // Line-level review comments with thread info
    // Use GraphQL to get resolved status, then REST API for comment details
    let lineComments = [];
    let commentStateMap = new Map();
    
    try {
      // Use GraphQL to get comment thread resolved status
      const [owner, repoName] = repoPath.split('/');
      const graphqlQuery = {
        query: `query($owner: String!, $repo: String!, $prNumber: Int!) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $prNumber) {
              reviewThreads(first: 100) {
                nodes {
                  isResolved
                  comments(first: 100) {
                    nodes {
                      databaseId
                    }
                  }
                }
              }
            }
          }
        }`,
        variables: {
          owner: owner,
          repo: repoName,
          prNumber: prNumber
        }
      };
      
      // Write GraphQL query to temp file to avoid shell escaping issues
      const tempDir = await mkdtemp(join(tmpdir(), 'gh-pr-review-'));
      const queryFile = join(tempDir, 'query.json');
      await writeFile(queryFile, JSON.stringify(graphqlQuery), 'utf-8');
      
      try {
        const graphqlCommand = `gh api graphql --input "${queryFile}"`;
        const { stdout: graphqlOutput } = await execAsync(graphqlCommand, { cwd: repoRoot });
        
        if (graphqlOutput && graphqlOutput.trim()) {
          const graphqlData = JSON.parse(graphqlOutput);
          const threads = graphqlData?.data?.repository?.pullRequest?.reviewThreads?.nodes || [];
          for (const thread of threads) {
            const isResolved = thread.isResolved;
            for (const comment of thread.comments.nodes) {
              if (comment.databaseId) {
                commentStateMap.set(comment.databaseId, isResolved ? 'RESOLVED' : null);
              }
            }
          }
        }
      } finally {
        // Clean up temp file
        try {
          await rm(tempDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
      }
    } catch (error) {
      // GraphQL failed, continue with REST API only (no resolved status)
    }
    
    // Fetch comments via REST API
    const lineCommentsCommand = `gh api repos/${repoPath}/pulls/${prNumber}/comments`;
    try {
      const { stdout: lineCommentsOutput } = await execAsync(lineCommentsCommand, { cwd: repoRoot });
      if (lineCommentsOutput && lineCommentsOutput.trim()) {
        lineComments = JSON.parse(lineCommentsOutput);
        if (Array.isArray(lineComments)) {
          for (const comment of lineComments) {
            const resolvedState = commentStateMap.get(comment.id) || null;
            comments.push({
              id: comment.id,
              body: comment.body,
              user: comment.user,
              created_at: comment.created_at,
              html_url: comment.html_url,
              path: comment.path,
              line: comment.line || comment.original_line,
              diff_hunk: comment.diff_hunk,
              in_reply_to_id: comment.in_reply_to_id || null,
              type: 'line_comment',
              commit_id: comment.commit_id,
              original_commit_id: comment.original_commit_id,
              state: resolvedState
            });
          }
        }
      }
    } catch (error) {
      // Continue
    }

    if (comments.length === 0) {
      return createTextResponse(`No review comments found for PR #${prNumber}`);
    }

    // Separate general comments from file comments
    const generalComments = comments.filter(c => !c.path);
    const fileComments = comments.filter(c => c.path);

    // Build threads for file comments
    const fileThreads = buildCommentThreads(fileComments);

    // Group threads by file
    const threadsByFile = new Map();
    for (const thread of fileThreads) {
      const filePath = thread.root.path;
      if (!threadsByFile.has(filePath)) {
        threadsByFile.set(filePath, []);
      }
      threadsByFile.get(filePath).push(thread);
    }

    // Sort threads within each file by line number
    for (const [filePath, threads] of threadsByFile) {
      threads.sort((a, b) => (a.root.line || 0) - (b.root.line || 0));
    }

    // Build output
    const output = [];
    output.push(`# PR Review Tasks - PR #${prNumber}`);
    output.push(``);
    output.push(`## PR Information`);
    output.push(``);
    output.push(`| Field | Value |`);
    output.push(`|-------|-------|`);
    output.push(`| **Title** | ${prData.title || 'N/A'} |`);
    output.push(`| **State** | ${prData.state || 'N/A'} |`);
    output.push(`| **Author** | @${prData.author?.login || 'N/A'} |`);
    output.push(`| **Repository** | ${repoPath} |`);
    output.push(`| **Base Branch** | \`${prData.baseRefName || 'N/A'}\` |`);
    output.push(`| **Head Branch** | \`${prData.headRefName || 'N/A'}\` |`);
    output.push(`| **Changes** | +${prData.additions || 0} -${prData.deletions || 0} across ${prData.changedFiles || files.length} files |`);
    output.push(`| **URL** | ${prData.url || 'N/A'} |`);
    output.push(`| **Created** | ${formatDate(prData.createdAt) || 'N/A'} |`);
    output.push(`| **Updated** | ${formatDate(prData.updatedAt) || 'N/A'} |`);
    output.push(``);

    // PR Description
    if (prData.body && prData.body.trim()) {
      output.push(`### Description`);
      output.push(``);
      output.push(prData.body);
      output.push(``);
    }

    // Review summary table
    if (reviewsSummary.length > 0) {
      output.push(`## Review Summary`);
      output.push(``);
      output.push(`| Reviewer | State | Date |`);
      output.push(`|----------|-------|------|`);
      for (const review of reviewsSummary) {
        const stateIcon = review.state === 'APPROVED' ? '[APPROVED]' :
                          review.state === 'CHANGES_REQUESTED' ? '[CHANGES REQUESTED]' :
                          `[${review.state}]`;
        output.push(`| @${review.login} | ${stateIcon} | ${formatDate(review.submitted_at) || 'N/A'} |`);
      }
      output.push(``);
    }

    // Count total discussion threads
    const totalThreads = generalComments.length + fileThreads.length;
    const totalReplies = fileThreads.reduce((sum, t) => sum + t.replies.length, 0);

    output.push(`## Statistics`);
    output.push(``);
    output.push(`- **Total Discussion Threads:** ${totalThreads}`);
    output.push(`- **Total Replies:** ${totalReplies}`);
    output.push(`- **Files with Comments:** ${threadsByFile.size}`);
    output.push(``);

    // Files changed list
    if (files.length > 0) {
      output.push(`## Files Changed in PR`);
      output.push(``);
      for (const file of files) {
        const hasComments = threadsByFile.has(file.path);
        const commentIndicator = hasComments ? ' (has comments)' : '';
        output.push(`- \`${file.path}\` (+${file.additions} -${file.deletions})${commentIndicator}`);
      }
      output.push(``);
    }

    let taskNumber = 1;

    // General PR comments section
    if (generalComments.length > 0) {
      output.push(`---`);
      output.push(``);
      output.push(`## General PR Comments`);
      output.push(``);

      for (const comment of generalComments) {
        const isResolved = isCommentResolved(comment);
        const statusText = isResolved ? 'Resolved' : 'Pending';
        const checkbox = isResolved ? '[x]' : '[ ]';
        
        output.push(`### Task ${taskNumber}`);
        output.push(``);
        output.push(`${checkbox} **Status:** ${statusText}`);
        output.push(``);
        output.push(`**Reviewer:** @${comment.user?.login || 'unknown'}`);
        if (comment.state) {
          output.push(`**Review State:** ${comment.state}`);
        }
        if (comment.created_at) {
          output.push(`**Posted:** ${formatDate(comment.created_at)}`);
        }
        if (comment.html_url) {
          output.push(`**Link:** [View on GitHub](${comment.html_url})`);
        }
        output.push(``);
        output.push(`**Comment:**`);
        output.push(``);
        output.push(`${comment.body}`);
        output.push(``);
        taskNumber++;
      }
    }

    // File comments organized by file with threads
    const sortedFiles = Array.from(threadsByFile.keys()).sort();

    for (const filePath of sortedFiles) {
      const threads = threadsByFile.get(filePath);
      const file = fileMap.get(filePath);

      output.push(`---`);
      output.push(``);
      output.push(`## File: \`${filePath}\``);
      output.push(``);
      if (file) {
        output.push(`**Changes:** +${file.additions} -${file.deletions}`);
        output.push(``);
      }

      for (const thread of threads) {
        const replyCount = thread.replies.length;
        const threadLabel = replyCount > 0 ? ` (${replyCount} ${replyCount === 1 ? 'reply' : 'replies'})` : '';
        const isResolved = isCommentResolved(thread.root);
        const statusText = isResolved ? 'Resolved' : 'Pending';
        const checkbox = isResolved ? '[x]' : '[ ]';

        output.push(`### Task ${taskNumber}${threadLabel}`);
        output.push(``);
        output.push(`${checkbox} **Status:** ${statusText}`);
        output.push(``);

        // Root comment
        const root = thread.root;
        output.push(`**Reviewer:** @${root.user?.login || 'unknown'}`);
        if (root.line) {
          output.push(`**Location:** Line ${root.line}`);
        }
        if (root.created_at) {
          output.push(`**Posted:** ${formatDate(root.created_at)}`);
        }
        if (root.html_url) {
          output.push(`**Link:** [View on GitHub](${root.html_url})`);
        }
        output.push(``);
        output.push(`**Comment:**`);
        output.push(``);
        output.push(`${root.body}`);
        output.push(``);

        // Replies (threaded)
        if (thread.replies.length > 0) {
          output.push(`**Replies:**`);
          output.push(``);
          for (const reply of thread.replies) {
            output.push(`> **@${reply.user?.login || 'unknown'}** (${formatDate(reply.created_at)})${reply.html_url ? ` - [View](${reply.html_url})` : ''}`);
            output.push(`>`);
            // Indent reply body
            const replyLines = reply.body.split('\n');
            for (const line of replyLines) {
              output.push(`> ${line}`);
            }
            output.push(``);
          }
        }

        // Code context (only show once per thread)
        if (root.diff_hunk) {
          output.push(`**Code Context:**`);
          output.push(``);
          output.push(`\`\`\`diff`);
          output.push(root.diff_hunk);
          output.push(`\`\`\``);
          output.push(``);
        }

        taskNumber++;
      }
    }

    const markdownContent = output.join("\n");

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const fileName = `pr-${prNumber}-review-${timestamp}.md`;
    const filePath = join(repoRoot, fileName);

    try {
      await writeFile(filePath, markdownContent, 'utf-8');

      if (!existsSync(filePath)) {
        throw new Error(`File was not created at ${filePath}`);
      }
    } catch (writeError) {
      const errorMessage = writeError.message || String(writeError);
      throw new Error(`Failed to write markdown file: ${errorMessage}\n\nAttempted path: ${filePath}\nRepository root: ${repoRoot}`);
    }

    return createTextResponse(`PR review comments have been written to markdown file.\n\n**File Location:** ${filePath}\n\n**Summary:**\n- ${totalThreads} discussion thread(s) with ${totalReplies} total replies\n- ${threadsByFile.size} file(s) have comments\n- Comments organized by file with threaded conversations\n- Checkboxes added for tracking status\n\n**CRITICAL: AWAITING USER INSTRUCTIONS**\n\nDO NOT proceed with addressing PR reviews automatically. You MUST wait for the user to review the markdown file and provide explicit instructions on how to proceed. The user will tell you what actions to take next.`);
  } catch (error) {
    const errorMessage = error.message || String(error);
    return createErrorResponse(`Error fetching PR comments: ${errorMessage}\n\nTroubleshooting:\n- Ensure 'gh' CLI is installed: gh --version\n- Ensure you're authenticated: gh auth status\n- Verify PR number ${prNumber} exists and you have access\n- If repo auto-detection fails, provide 'repo' parameter as 'owner/repo'`);
  }
}

