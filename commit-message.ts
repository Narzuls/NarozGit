export type CommitContext = {
  stat: string;
  diff: string;
  isTruncated: boolean;
  recentSubjects: string[];
  isAmend: boolean;
};

/** The instructions the helper agent receives. The diff comes from git on the host, never from the browser. */
export function buildCommitPrompt(context: CommitContext): string {
  return [
    "Write a git commit message for the changes below. You do not need any tools or files: everything is in this message.",
    "Rules:",
    "- First line: the subject, imperative mood, at most 72 characters, no trailing period.",
    "- If the change needs explaining, add a blank line, then a short body wrapped at 72 characters about what changed and why.",
    "- Match the style of the recent commit subjects if they show one (for example a type prefix).",
    "- Reply with the commit message only: no quotes, no code fences, no explanation.",
    ...(context.isAmend ? ["- This replaces the message of the last commit, so describe the whole commit as it will be after the amend."] : []),
    "",
    "Recent commit subjects:",
    ...(context.recentSubjects.length === 0 ? ["(none yet)"] : context.recentSubjects.map((subject) => `- ${subject}`)),
    "",
    "Changed files:",
    context.stat.trim(),
    "",
    context.isTruncated ? "Diff (cut because it is large; the file list above is complete):" : "Diff:",
    context.diff,
  ].join("\n");
}

/** Removes what models often add around the message: fences, surrounding quotes, a "Commit message:" label. */
export function cleanCommitMessage(reply: string): string {
  let text = reply.trim().replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/, "").trim();
  text = text.replace(/^(commit message|message)\s*:\s*/i, "").trim();
  if (text.length > 1 && /^(["'`])[\s\S]*\1$/.test(text)) text = text.slice(1, -1).trim();
  return text;
}
