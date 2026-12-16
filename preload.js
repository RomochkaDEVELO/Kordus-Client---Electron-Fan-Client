// Runs inside kordusclient.com and detects configured nicknames in new text.
const { ipcRenderer } = require('electron');

(function () {
  if (location.hostname !== 'kordusclient.com') return;
  if (/^\/(login|callback)/.test(location.pathname)) return; // Login page

  const SEEN_KEY = 'kfc_seen_v1';
  const SEEN_MAX = 500;
  const SKIP_TAGS = /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/;

  let cfg = { names: [] };
  let re = null;
  let armed = false;
  let seen = [];
  let saveTimer = null;

  // ---------- storage ----------
  function loadSeen() {
    try {
      const raw = localStorage.getItem(SEEN_KEY);
      return raw === null ? null : JSON.parse(raw);
    } catch { return null; }
  }
  function saveSeenSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen.slice(-SEEN_MAX))); } catch {}
    }, 500);
  }
  function textWalker(root) {
    return document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || SKIP_TAGS.test(p.tagName)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
  }

  // ---------- configured nicknames ----------
  function buildRe() {
    const alts = cfg.names
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .filter(Boolean);
    re = alts.length ? new RegExp('(?:' + alts.join('|') + ')(?![\\p{L}\\p{N}_])', 'iu') : null;
  }

  // Move up the DOM only when the nickname is wrapped without other text (e.g. <a>@nick</a>),
  // so the notification contains the message itself, not neighboring content.
  function contextOf(textNode, matchLen) {
    let el = textNode.parentElement;
    for (let i = 0; i < 5 && el && el.parentElement && el.parentElement !== document.body
      && el.textContent.trim().length <= matchLen + 2; i++) el = el.parentElement;
    return el;
  }

  function checkNames(root) {
    if (!re || !root) return;
    const walker = textWalker(root);
    let n;
    while ((n = walker.nextNode())) {
      const hit = re.exec(n.nodeValue);
      if (!hit) continue;
      const ctx = contextOf(n, hit[0].length);
      if (!ctx) continue;
      const key = ctx.textContent.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (seen.includes(key)) continue;
      seen.push(key);
      if (seen.length > SEEN_MAX * 2) seen = seen.slice(-SEEN_MAX);
      saveSeenSoon();
      if (armed) ipcRenderer.send('mention', { text: key });
    }
  }

  // ---------- startup ----------
  async function init() {
    try { cfg = await ipcRenderer.invoke('get-settings'); } catch {}
    buildRe();
    ipcRenderer.on('settings-changed', (_e, c) => { cfg = c; buildRe(); });

    const storedSeen = loadSeen();
    seen = storedSeen || [];
    checkNames(document.body);
    armed = true;
    if (storedSeen === null) saveSeenSoon();

    const pending = new Set();
    let timer = null;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const roots = [...pending]; pending.clear();
        roots.forEach(checkNames);
      }, 300);
    };

    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') {
          if (m.target.parentElement) pending.add(m.target.parentElement);
        } else {
          m.addedNodes.forEach((node) => {
            const root = node.nodeType === 1 ? node : node.parentElement;
            if (root) pending.add(root);
          });
        }
      }
      schedule();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });

    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(schedule)
        .observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
  else init();
})();
