import { foldVietnamese } from "./formatters.js";

const graphemes = new Intl.Segmenter("vi", { granularity: "grapheme" });

export function suggestionValue(name, limit) {
  name = name.replace(/[\r\n]+/g, " ");
  if (!(limit > 0) || name.length <= limit) return name;
  return name.slice(0, graphemes.segment(name).containing(limit).index);
}

// Each UTF-16 offset in the search key points back to a whole original grapheme.
export function highlightParts(name, query) {
  const term = foldVietnamese(query);
  const plain = [{ text: name, match: false }];
  if (!term) return plain;
  let key = "";
  const offsets = [];
  for (const { segment, index } of graphemes.segment(name)) {
    const space = !segment.trim();
    if (space && key.endsWith(" ")) continue;
    const folded = space ? " " : foldVietnamese(segment);
    key += folded;
    for (let i = 0; i < folded.length; i++) offsets.push([index, index + segment.length]);
  }

  const parts = [];
  let from = 0;
  let cursor = 0;
  while (from < key.length) {
    const hit = key.indexOf(term, from);
    if (hit < 0) break;
    const start = offsets[hit][0];
    const end = offsets[hit + term.length - 1][1];
    if (start > cursor) parts.push({ text: name.slice(cursor, start), match: false });
    if (start >= cursor) parts.push({ text: name.slice(start, end), match: true });
    else parts.at(-1).text += name.slice(cursor, end);
    cursor = end;
    from = hit + term.length;
  }
  if (!parts.length) return plain;
  if (cursor < name.length) parts.push({ text: name.slice(cursor), match: false });
  return parts;
}
