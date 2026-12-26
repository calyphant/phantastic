import { marked, type Token, type Tokens } from "marked";

// Safe markdown tokeniser over `marked.lexer()` for AI output (Phase 7 D23). Raw HTML tokens are
// converted to plain text and link URLs are restricted strictly to http:/https: so AiMarkdown.svelte
// renders pure Svelte nodes with zero `{@html}`.

export type SafeInline =
  | { type: "text"; text: string }
  | { type: "strong"; children: SafeInline[] }
  | { type: "em"; children: SafeInline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: SafeInline[] }
  | { type: "br" };

export type SafeBlock =
  | { type: "heading"; depth: 1 | 2 | 3 | 4 | 5 | 6; children: SafeInline[] }
  | { type: "paragraph"; children: SafeInline[] }
  | { type: "code"; lang: string; text: string }
  | { type: "list"; ordered: boolean; items: SafeBlock[][] }
  | { type: "blockquote"; blocks: SafeBlock[] }
  | { type: "table"; headers: SafeInline[][]; rows: SafeInline[][][] }
  | { type: "hr" };

export const MAX_MARKDOWN_DEPTH = 10;

/** Allow only `http:` and `https:` URLs; everything else (including `javascript:`/`data:`) is null. */
export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw, "https://invalid.local");
    // Reject relative/protocol-less tricks that only resolve against the dummy base unless raw starts with http(s)://
    if (!/^https?:\/\//i.test(raw.trim())) return null;
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function plainText(token: Token): string {
  return "text" in token && typeof token.text === "string" ? token.text : token.raw;
}

function inlineTokens(tokens: readonly Token[] | undefined, depth = 0): SafeInline[] {
  if (!tokens) return [];
  const out: SafeInline[] = [];
  for (const token of tokens) {
    if (depth >= MAX_MARKDOWN_DEPTH) {
      out.push({ type: "text", text: plainText(token) });
      continue;
    }
    switch (token.type) {
      case "text":
      case "escape":
        out.push({ type: "text", text: plainText(token) });
        break;
      case "html":
        // Never pass raw HTML through; render literally as text.
        out.push({ type: "text", text: token.raw });
        break;
      case "strong":
        out.push({
          type: "strong",
          children: inlineTokens((token as Tokens.Strong).tokens, depth + 1),
        });
        break;
      case "em":
        out.push({
          type: "em",
          children: inlineTokens((token as Tokens.Em).tokens, depth + 1),
        });
        break;
      case "codespan":
        out.push({ type: "code", text: (token as Tokens.Codespan).text });
        break;
      case "br":
        out.push({ type: "br" });
        break;
      case "link": {
        const link = token as Tokens.Link;
        const href = safeHttpUrl(link.href);
        const children = inlineTokens(link.tokens, depth + 1);
        if (href) {
          out.push({ type: "link", href, children });
        } else {
          out.push(...children);
        }
        break;
      }
      case "image":
        // Drop embedded images (external tracking pixels / onerror vectors), keep alt text.
        out.push({ type: "text", text: (token as Tokens.Image).text || "" });
        break;
      default:
        if ("text" in token && typeof token.text === "string") {
          out.push({ type: "text", text: token.text });
        }
        break;
    }
  }
  return out;
}

function blockTokens(tokens: readonly Token[], depth = 0): SafeBlock[] {
  const out: SafeBlock[] = [];
  for (const token of tokens) {
    if (token.type === "space") continue;
    if (depth >= MAX_MARKDOWN_DEPTH) {
      const text = plainText(token).trim();
      if (text) out.push({ type: "paragraph", children: [{ type: "text", text }] });
      continue;
    }
    switch (token.type) {
      case "heading": {
        const h = token as Tokens.Heading;
        const headingDepth = Math.min(6, Math.max(1, h.depth)) as 1 | 2 | 3 | 4 | 5 | 6;
        out.push({
          type: "heading",
          depth: headingDepth,
          children: inlineTokens(h.tokens, depth + 1),
        });
        break;
      }
      case "paragraph":
        out.push({
          type: "paragraph",
          children: inlineTokens((token as Tokens.Paragraph).tokens, depth + 1),
        });
        break;
      case "code": {
        const c = token as Tokens.Code;
        out.push({ type: "code", lang: (c.lang ?? "").trim().toLowerCase(), text: c.text });
        break;
      }
      case "list": {
        const list = token as Tokens.List;
        const items = list.items.map((item) => {
          if (item.tokens && item.tokens.length > 0) {
            // Convert `text` tokens inside tight list items to paragraphs so nested code/lists survive.
            const normalized = item.tokens.map((t) =>
              t.type === "text" && "tokens" in t && Array.isArray(t.tokens)
                ? { type: "paragraph", raw: t.raw, text: t.text, tokens: t.tokens }
                : t
            ) as Token[];
            const parsed = blockTokens(normalized, depth + 1);
            if (parsed.length > 0) return parsed;
          }
          return [
            { type: "paragraph" as const, children: [{ type: "text" as const, text: item.text }] },
          ];
        });
        out.push({ type: "list", ordered: Boolean(list.ordered), items });
        break;
      }
      case "blockquote":
        out.push({
          type: "blockquote",
          blocks: blockTokens((token as Tokens.Blockquote).tokens ?? [], depth + 1),
        });
        break;
      case "table": {
        const t = token as Tokens.Table;
        out.push({
          type: "table",
          headers: t.header.map((cell) => inlineTokens(cell.tokens, depth + 1)),
          rows: t.rows.map((row) => row.map((cell) => inlineTokens(cell.tokens, depth + 1))),
        });
        break;
      }
      case "hr":
        out.push({ type: "hr" });
        break;
      case "html":
        out.push({ type: "paragraph", children: [{ type: "text", text: token.raw }] });
        break;
      default:
        if ("text" in token && typeof token.text === "string" && token.text.trim()) {
          out.push({ type: "paragraph", children: [{ type: "text", text: token.text }] });
        }
        break;
    }
  }
  return out;
}

/** Parse untrusted AI markdown into a safe allowlisted block AST. */
export function parseSafeMarkdown(markdown: string): SafeBlock[] {
  if (!markdown) return [];
  return blockTokens(marked.lexer(markdown), 0);
}
