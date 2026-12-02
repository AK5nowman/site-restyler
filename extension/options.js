import { loadConfig, patternToRegExp, matchesUrl } from './common.js';

const $ = (sel) => document.querySelector(sel);

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}

let cfg = { admin: [], user: [], allowUser: true };
let testUrl = '';
let saveTimer = null;
let statusTimer = null;
let badges = []; // { rule, node }

function setStatus(text) {
  const s = $('#status');
  s.textContent = text;
  clearTimeout(statusTimer);
  if (text && text !== 'Saving…') statusTimer = setTimeout(() => (s.textContent = ''), 2500);
}

async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  await chrome.storage.local.set({ rules: cfg.user });
  setStatus('Saved. Open tabs updated.');
}

function scheduleSave() {
  setStatus('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && saveTimer) saveNow();
});

function newRule(over = {}) {
  return {
    id: crypto.randomUUID(),
    name: '',
    pattern: '',
    css: '',
    enabled: true,
    ...over,
  };
}

function refreshBadges() {
  for (const { rule, node } of badges) {
    node.className = 'badge';
    if (rule.pattern && !patternToRegExp(rule.pattern)) {
      node.textContent = 'Invalid pattern';
      node.classList.add('bad');
    } else if (!testUrl || !rule.pattern) {
      node.textContent = '';
    } else if (matchesUrl(rule.pattern, testUrl)) {
      node.textContent = 'Matches test URL';
      node.classList.add('ok');
    } else {
      node.textContent = 'No match for test URL';
    }
  }
}

function ruleCard(rule) {
  const badge = el('span', { class: 'badge' });
  badges.push({ rule, node: badge });

  const card = el('div', { class: 'rule' + (rule.enabled === false ? ' off' : '') });

  const toggle = el('input', {
    type: 'checkbox',
    checked: rule.enabled !== false,
    disabled: !cfg.allowUser,
    onchange: (e) => {
      rule.enabled = e.target.checked;
      card.classList.toggle('off', !rule.enabled);
      scheduleSave();
    },
  });

  card.append(
    el('div', { class: 'rule-top' },
      el('input', {
        type: 'text', class: 'name', placeholder: 'Rule name (optional)', value: rule.name || '',
        oninput: (e) => { rule.name = e.target.value; scheduleSave(); },
      }),
      el('label', { class: 'switch' }, toggle, 'On'),
      el('button', {
        class: 'danger', textContent: 'Delete',
        onclick: () => {
          if (!confirm('Delete this rule?')) return;
          cfg.user = cfg.user.filter((r) => r !== rule);
          scheduleSave();
          render();
        },
      }),
    ),
    el('div', { class: 'field-label' }, el('span', {}, 'Site pattern'), badge),
    el('input', {
      type: 'text', placeholder: 'example.com   or   example.com/wiki/*', value: rule.pattern || '',
      spellcheck: false,
      oninput: (e) => { rule.pattern = e.target.value; refreshBadges(); scheduleSave(); },
    }),
    el('div', { class: 'field-label' }, el('span', {}, 'CSS')),
    el('textarea', {
      value: rule.css || '', spellcheck: false,
      placeholder: '.sidebar { display: none !important; }',
      oninput: (e) => { rule.css = e.target.value; scheduleSave(); },
    }),
  );
  return card;
}

function adminSection() {
  if (!cfg.admin.length) return null;
  return el('section', {},
    el('details', { class: 'admin' },
      el('summary', {}, `Rules from your administrator (${cfg.admin.length}, read-only)`),
      cfg.admin.map((r) =>
        el('div', { class: 'admin-rule' },
          el('div', { class: 'meta' }, `${r.name}  ·  ${r.pattern}`),
          el('pre', { textContent: r.css }),
        ),
      ),
    ),
  );
}

function userSection() {
  const section = el('section', {});
  section.append(
    el('div', { class: 'section-head' },
      el('h2', {}, 'Your rules'),
      el('div', { class: 'toolbar' },
        el('button', {
          class: 'primary', textContent: 'Add rule', disabled: !cfg.allowUser,
          onclick: () => {
            cfg.user.unshift(newRule({ css: '/* your CSS here */\n' }));
            scheduleSave();
            render();
          },
        }),
        el('button', { textContent: 'Import…', disabled: !cfg.allowUser, onclick: () => $('#importFile').click() }),
        el('button', { textContent: 'Export', onclick: exportRules, disabled: !cfg.user.length }),
      ),
    ),
  );

  if (!cfg.allowUser) {
    section.append(el('div', { class: 'lock' }, 'Personal rules are turned off by your administrator.'));
    return section;
  }

  section.append(
    el('div', { class: 'tester' },
      el('label', { for: 'testUrl' }, 'Test a URL:'),
      el('input', {
        id: 'testUrl', type: 'text', value: testUrl, spellcheck: false,
        placeholder: 'https://example.com/some/page  (shows which rules match)',
        oninput: (e) => { testUrl = e.target.value.trim(); refreshBadges(); },
      }),
    ),
  );

  if (!cfg.user.length) {
    section.append(el('div', { class: 'empty' }, 'No rules yet. Click "Add rule" to restyle a site.'));
  } else {
    section.append(...cfg.user.map(ruleCard));
  }

  section.append(
    el('p', { class: 'help' },
      'Patterns: ', el('code', {}, 'example.com'), ' matches the site and its subdomains; ',
      el('code', {}, 'example.com/docs/*'), ' limits it to a path; ',
      el('code', {}, '*'), ' matches any text. Add ', el('code', {}, '!important'),
      ' to a declaration if the page\'s own styles win.'),
  );
  return section;
}

function render() {
  badges = [];
  $('#app').replaceChildren(...[adminSection(), userSection()].filter(Boolean));
  refreshBadges();
}

function exportRules() {
  const data = {
    app: 'site-restyler',
    version: 1,
    rules: cfg.user.map(({ name, pattern, css, enabled }) => ({ name, pattern, css, enabled })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'site-restyler-rules.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    const list = Array.isArray(json) ? json : json.rules;
    if (!Array.isArray(list)) throw new Error('No "rules" list found.');
    const incoming = list
      .filter((r) => r && typeof r.pattern === 'string' && typeof r.css === 'string')
      .map((r) => newRule({
        name: String(r.name || ''), pattern: r.pattern, css: r.css, enabled: r.enabled !== false,
      }));
    if (!incoming.length) throw new Error('No valid rules in that file.');
    cfg.user.push(...incoming);
    await saveNow();
    render();
    setStatus(`Imported ${incoming.length} rule${incoming.length === 1 ? '' : 's'}.`);
  } catch (err) {
    alert('Import failed: ' + err.message);
  }
});

cfg = await loadConfig();
render();

// Pick up policy changes while the page is open.
chrome.storage.onChanged.addListener(async (_c, area) => {
  if (area === 'managed') {
    const fresh = await loadConfig();
    cfg.admin = fresh.admin;
    cfg.allowUser = fresh.allowUser;
    render();
  }
});
