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
  | { type: "list"; ordered: boolean; items: SafeInline[][] }
  | { type: "blockquote"; blocks: SafeBlock[] }
  | { type: "table"; headers: SafeInline[][]; rows: SafeInline[][][] }
  | { type: "hr" };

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

function inlineTokens(tokens: readonly Token[] | undefined): SafeInline[] {
  if (!tokens) return [];
  const out: SafeInline[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "text":
      case "escape":
        out.push({ type: "text", text: "text" in token ? String(token.text) : token.raw });
        break;
      case "html":
        // Never pass raw HTML through; render literally as text.
        out.push({ type: "text", text: token.raw });
        break;
      case "strong":
        out.push({ type: "strong", children: inlineTokens((token as Tokens.Strong).tokens) });
        break;
      case "em":
        out.push({ type: "em", children: inlineTokens((token as Tokens.Em).tokens) });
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
        const children = inlineTokens(link.tokens);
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

function blockTokens(tokens: readonly Token[]): SafeBlock[] {
  const out: SafeBlock[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "space":
        break;
      case "heading": {
        const h = token as Tokens.Heading;
        const depth = Math.min(6, Math.max(1, h.depth)) as 1 | 2 | 3 | 4 | 5 | 6;
        out.push({ type: "heading", depth, children: inlineTokens(h.tokens) });
        break;
      }
      case "paragraph":
        out.push({
          type: "paragraph",
          children: inlineTokens((token as Tokens.Paragraph).tokens),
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
          const first = item.tokens?.find((t) => t.type === "text" || t.type === "paragraph");
          if (first && "tokens" in first && Array.isArray(first.tokens)) {
            return inlineTokens(first.tokens);
          }
          return [{ type: "text" as const, text: item.text }];
        });
        out.push({ type: "list", ordered: Boolean(list.ordered), items });
        break;
      }
      case "blockquote":
        out.push({
          type: "blockquote",
          blocks: blockTokens((token as Tokens.Blockquote).tokens ?? []),
        });
        break;
      case "table": {
        const t = token as Tokens.Table;
        out.push({
          type: "table",
          headers: t.header.map((cell) => inlineTokens(cell.tokens)),
          rows: t.rows.map((row) => row.map((cell) => inlineTokens(cell.tokens))),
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
  return blockTokens(marked.lexer(markdown));
}
