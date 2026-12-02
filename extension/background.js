import { loadConfig, effectiveRules, matchesUrl } from './common.js';

const isWeb = (url) => /^https?:/i.test(url || '');

async function currentRules() {
  return effectiveRules(await loadConfig());
}

function frameTarget(tabId, frameId) {
  return { tabId, frameIds: [frameId] };
}

// Apply matching rules when a frame starts loading.
chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (!isWeb(d.url)) return;
  const rules = await currentRules();
  for (const r of rules) {
    if (matchesUrl(r.pattern, d.url)) {
      chrome.scripting
        .insertCSS({ target: frameTarget(d.tabId, d.frameId), css: r.css })
        .catch(() => {});
    }
  }
});

// Live updates: remove what we injected before, inject the new rules, in every open frame.
let chain = Promise.resolve();
function refreshAll() {
  chain = chain.then(doRefresh).catch((e) => console.error('Site Restyler refresh failed', e));
}

async function doRefresh() {
  const { lastApplied = [] } = await chrome.storage.session.get('lastApplied');
  const next = await currentRules();
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });

  for (const tab of tabs) {
    let frames = [];
    try {
      frames = (await chrome.webNavigation.getAllFrames({ tabId: tab.id })) || [];
    } catch {
      continue;
    }
    for (const f of frames) {
      if (!isWeb(f.url)) continue;
      const target = frameTarget(tab.id, f.frameId);
      for (const r of lastApplied) {
        if (matchesUrl(r.pattern, f.url)) {
          await chrome.scripting.removeCSS({ target, css: r.css }).catch(() => {});
        }
      }
      for (const r of next) {
        if (matchesUrl(r.pattern, f.url)) {
          await chrome.scripting.insertCSS({ target, css: r.css }).catch(() => {});
        }
      }
    }
  }
  await chrome.storage.session.set({ lastApplied: next });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === 'local' && changes.rules) || area === 'managed') refreshAll();
});

chrome.runtime.onInstalled.addListener(refreshAll);
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
