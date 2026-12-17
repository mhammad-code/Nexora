const MENTION_TOKEN_PATTERN =
  /@\[([^\]\r\n]{1,100})\]\(([a-zA-Z0-9_-]{1,64})\)/g;

export type CommentSegment =
  | { type: "text"; value: string }
  | { type: "mention"; displayName: string; userId: string };

export type ActiveMentionMatch = {
  atIndex: number;
  caretIndex: number;
  query: string;
};

export function sanitizeMentionDisplayName(name: string): string {
  const cleaned = name.replace(/[\[\]\r\n]+/g, " ").trim();
  return cleaned || "User";
}

export function formatMentionToken(
  displayName: string,
  userId: string
): string {
  return `@[${sanitizeMentionDisplayName(displayName)}](${userId})`;
}

/**
 * Extract deduplicated user IDs from `@[Display Name](userId)` mention tokens.
 */
export function extractMentionedUserIds(content: string): string[] {
  const regex = new RegExp(MENTION_TOKEN_PATTERN.source, "g");
  const ids = new Set<string>();

  for (const match of content.matchAll(regex)) {
    const userId = match[2]?.trim();
    if (userId) {
      ids.add(userId);
    }
  }

  return Array.from(ids);
}

/**
 * Split comment content into plain-text and structured mention segments
 * without interpreting any content as HTML.
 */
export function parseCommentSegments(content: string): CommentSegment[] {
  if (!content) {
    return [];
  }

  const regex = new RegExp(MENTION_TOKEN_PATTERN.source, "g");
  const segments: CommentSegment[] = [];
  let lastIndex = 0;

  for (const match of content.matchAll(regex)) {
    const matchIndex = match.index ?? 0;

    if (matchIndex > lastIndex) {
      segments.push({
        type: "text",
        value: content.slice(lastIndex, matchIndex),
      });
    }

    segments.push({
      type: "mention",
      displayName: match[1],
      userId: match[2],
    });

    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < content.length) {
    segments.push({
      type: "text",
      value: content.slice(lastIndex),
    });
  }

  return segments;
}

/**
 * Detect an active `@query` mention trigger at the caret position while
 * ignoring email addresses, existing mention tokens, and invalid contexts.
 */
export function getActiveMentionMatch(
  text: string,
  caretIndex: number
): ActiveMentionMatch | null {
  if (caretIndex < 1 || caretIndex > text.length) {
    return null;
  }

  const textBeforeCaret = text.slice(0, caretIndex);
  const atIndex = textBeforeCaret.lastIndexOf("@");

  if (atIndex === -1) {
    return null;
  }

  if (atIndex > 0) {
    const charBeforeAt = textBeforeCaret[atIndex - 1];
    if (!/[\s(\[{]/.test(charBeforeAt)) {
      return null;
    }
  }

  const query = textBeforeCaret.slice(atIndex + 1);

  if (
    query.length > 50 ||
    /^\s/.test(query) ||
    /[\r\n\[\]()]/.test(query)
  ) {
    return null;
  }

  return {
    atIndex,
    caretIndex,
    query,
  };
}
