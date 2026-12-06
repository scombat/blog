// The source hash: the fingerprint of the French version an English file translates.
// It covers the body and the translatable fields, after normalizing line endings and
// spaces, so that a change to a copied field (date, featured...) or to the layout of
// the YAML does not make a translation stale.
import { createHash } from "node:crypto";
import { kindOf } from "./fields.mjs";

/** Length of a source hash: the first 16 hex digits of SHA-256. */
export const HASH_PATTERN = /^[0-9a-f]{16}$/;

/**
 * Body text as the hash sees it: LF line endings, no trailing spaces, at most one
 * blank line in a row, no blank lines around.
 */
export function normalizeBody(body) {
  return String(body ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const text = (value) =>
  value === undefined || value === null ? null : String(value).trim();
const list = (value) => (Array.isArray(value) ? value : []);

/**
 * The translatable part of a piece: what a translator must translate, in a stable
 * order. Shared by the hash and by `translate:diff`.
 */
export function translatableView(collection, data, body) {
  const kind = kindOf(collection);
  const view = {
    title: text(data.title),
    description: text(data.description),
    highlight: text(data.highlight),
    tags: list(data.tags).map(String),
  };
  if (kind === "entry") {
    view.changes = list(data.changes).map((c) => text(c?.note));
  } else {
    view.planned = list(data.planned).map(text);
  }
  view.body = normalizeBody(body);
  return view;
}

/** Source hash of a French piece. */
export function sourceHash(collection, data, body) {
  const view = translatableView(collection, data, body);
  return createHash("sha256")
    .update(JSON.stringify(view))
    .digest("hex")
    .slice(0, 16);
}
