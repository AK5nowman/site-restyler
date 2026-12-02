// Shared by the background worker and the settings page.

const escRe = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const glob = (s) => escRe(s).replace(/\*/g, '.*');

/**
 * Pattern forms:
 *   "example.com"                 any http(s) page on example.com and its subdomains
 *   "example.com/wiki/*"          only paths under /wiki/
 *   "*.example.com"               subdomains
 *   "https://example.com/a*"      full-URL glob (anything with "://")
 * "*" matches any run of characters.
 */
export function patternToRegExp(pattern) {
  const p = (pattern || '').trim();
  if (!p) return null;
  try {
    if (p.includes('://')) return new RegExp('^' + glob(p) + '$', 'i');
    const slash = p.indexOf('/');
    const host = slash < 0 ? p : p.slice(0, slash);
    const path = slash < 0 ? '' : p.slice(slash);
    const hostRe = escRe(host).replace(/\*/g, '[^/]*');
    const pathRe = path ? glob(path) : '(?:/.*)?';
    return new RegExp('^https?://(?:[^/]*\\.)?' + hostRe + '(?::\\d+)?' + pathRe + '$', 'i');
  } catch {
    return null;
  }
}

export function matchesUrl(pattern, url) {
  const re = patternToRegExp(pattern);
  return !!re && re.test(url || '');
}

async function bundledDefaults() {
  try {
    const res = await fetch(chrome.runtime.getURL('defaults.json'));
    const json = await res.json();
    return Array.isArray(json.rules) ? json.rules : [];
  } catch {
    return [];
  }
}

async function managedPolicy() {
  try {
    return (await chrome.storage.managed.get(null)) || {};
  } catch {
    return {};
  }
}

/** Returns { admin, user, allowUser }. */
export async function loadConfig() {
  const [bundled, managed, local] = await Promise.all([
    bundledDefaults(),
    managedPolicy(),
    chrome.storage.local.get('rules'),
  ]);
  const adminRaw = [...bundled, ...(Array.isArray(managed.adminRules) ? managed.adminRules : [])];
  const admin = adminRaw
    .filter((r) => r && r.pattern && typeof r.css === 'string')
    .map((r, i) => ({
      id: 'admin-' + i,
      name: r.name || 'Admin rule ' + (i + 1),
      pattern: r.pattern,
      css: r.css,
      enabled: true,
      admin: true,
    }));
  const allowUser = managed.allowUserRules !== false;
  const user = Array.isArray(local.rules) ? local.rules : [];
  return { admin, user, allowUser };
}

/** The rules that should actually be injected. */
export function effectiveRules({ admin, user, allowUser }) {
  const mine = allowUser ? user.filter((r) => r.enabled !== false && r.pattern && r.css) : [];
  return [...admin, ...mine].map((r) => ({ pattern: r.pattern, css: r.css }));
}
