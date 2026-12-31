'use strict';

// Reads the addresses of a text file (CSV, TXT, JSON, copied emails). Each @ is read from its own place, so nothing
// around an address changes it: o'brien@example.com stays whole, 'jo@example.com' loses its quotes.
const SEPARATORS = /[\s,;"<>|]+/;
const BEFORE = /(?:[^:'()[\]\\@]|(?<=[\p{L}\p{N}])'(?=[\p{L}\p{N}]))+$/u;
const AFTER = /^[\p{L}\p{N}\p{M}_-]+(?:\.[\p{L}\p{N}\p{M}_-]+)+/u;
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const MAX_LOCAL = 64;
const MAX_DOMAIN = 255;

function extractEmails(text) {
  const emails = new Set();
  for (const token of String(text ?? '').replace(INVISIBLE, '').split(SEPARATORS)) {
    for (let at = token.indexOf('@'); at >= 0; at = token.indexOf('@', at + 1)) {
      const local = token.slice(Math.max(0, at - MAX_LOCAL - 1), at).match(BEFORE)?.[0].replace(/^\{+/, '');
      const domain = token.slice(at + 1, at + 2 + MAX_DOMAIN).match(AFTER)?.[0];
      if (!local || !domain || local.length > MAX_LOCAL || domain.length > MAX_DOMAIN) continue;
      emails.add(`${local}@${domain}`.toLowerCase());
    }
  }
  return [...emails];
}

// UTF-8, or UTF-16 when the file starts with its mark (Excel "Unicode text").
function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}

module.exports = { extractEmails, decodeText };
