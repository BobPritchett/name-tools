/** Email extraction uses complete mailbox candidates, never substring matches. */
export interface ExtractedEmail {
  displayName: string;
  email: string;
  addressRaw: string;
}

const MAILBOX_RE = /^(?:[\p{L}\p{M}\p{N}!#$%&'*+/=?^_\x60{|}~-]+(?:\.[\p{L}\p{M}\p{N}!#$%&'*+/=?^_\x60{|}~-]+)*|"(?:[^"\\\r\n]|\\[^\r\n])+")@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])$/u;
const CANDIDATE_RE = /"(?:[^"\\\r\n]|\\[^\r\n])+"@[^\s<>()[\]]+|[^\s<>()[\]]+@[^\s<>()[\]]+/g;

function isMailbox(address: string): boolean {
  if (!MAILBOX_RE.test(address)) return false;
  const domain = address.slice(address.lastIndexOf('@') + 1);
  return domain.length <= 253 && domain.split('.').every(label => label.length <= 63);
}

function unquoteDisplay(display: string): string {
  const result = display.trim();
  const pairs: Record<string, string> = { '"': '"', "'": "'", '\u201c': '\u201d', '\u2018': '\u2019' };
  if (result.length >= 2 && pairs[result[0]] === result[result.length - 1]) {
    return result.slice(1, -1).replace(/\\(.)/g, '$1').trim();
  }
  return result;
}

function mailboxFromRaw(raw: string): string | null {
  let address = raw.trim();
  if (/^mailto:/i.test(address)) {
    try {
      address = decodeURIComponent(address.slice(7).split('?')[0]);
    } catch { return null; }
  } else {
    address = address.replace(/^smtp:/i, '');
  }
  return isMailbox(address) ? address : null;
}

function fromAddress(display: string, raw: string): ExtractedEmail | null {
  const address = mailboxFromRaw(raw);
  const displayName = unquoteDisplay(display);
  if (!address || displayName === display.trim() && hasEmail(display)) return null;
  return { displayName, email: address.toLowerCase(), addressRaw: raw };
}

export function extractEmail(text: string): ExtractedEmail | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const angle = trimmed.match(/^([^<>]*?)\s*<([^<>]+)>\s*$/);
  if (angle) return fromAddress(angle[1], angle[2].trim());
  // A malformed explicit address must not fall back to a partial bare match.
  if (/[<>]/.test(trimmed)) return null;

  const mailto = trimmed.match(/^(.*?)\s*\[(mailto:[^\]]+)\]\s*$/i);
  if (mailto) {
    const result = fromAddress(mailto[1], mailto[2]);
    return result ? { ...result, addressRaw: '[' + mailto[2] + ']' } : null;
  }
  if (/^mailto:/i.test(trimmed)) return fromAddress('', trimmed);

  const paren = trimmed.match(/^([^(]+)\s*\(([^)]+)\)\s*$/);
  if (paren && paren[1].includes('@')) return fromAddress(paren[2], paren[1].trim());

  const candidates = [...trimmed.matchAll(CANDIDATE_RE)];
  if (candidates.length !== 1) return null;
  const candidate = candidates[0];
  const display = (trimmed.slice(0, candidate.index) + trimmed.slice(candidate.index! + candidate[0].length)).trim();
  if (display.includes('@')) return null;
  return fromAddress(display, candidate[0]);
}

export function hasEmail(text: string): boolean {
  return [...text.matchAll(CANDIDATE_RE)].some(match => mailboxFromRaw(match[0].replace(/[,;]$/, '')) !== null);
}
