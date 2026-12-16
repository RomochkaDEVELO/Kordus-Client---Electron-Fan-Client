// Runs inside kordusclient.com and detects mentions in two ways:
//  1) "()" or "(N)" appears before a chat name;
//  2) new text contains one of the configured nicknames (e.g. @nick).
const { ipcRenderer } = require('electron');

(function () {
  if (location.hostname !== 'kordusclient.com') return;
  if (/^\/(login|callback)/.test(location.pathname)) return; // Login page

  const SEEN_KEY = 'kfc_seen_v1';
  const MARKS_KEY = 'kfc_marks_v1';
  const SEEN_MAX = 500;
  const MARK_RE = /^\s*\(\s*(\d*)\s*\)\s*[-–—]?\s*/;   // "()", "(3)", "() - chat"
  const SKIP_TAGS = /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/;
  // The site renders "()" with CSS (chat-room-button > p.name::before), so it is absent from page text.
  const ROOM_NAME_SEL = 'chat-room-button .name';
  const POLL_MS = 2000;

  let cfg = { names: [] };
  let re = null;
  let armed = false;       // For @nick mentions
  let marksArmed = false;  // For the "()" marker
  let seen = [];
  let marks = new Map();   // Chat name -> count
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
  function loadMarks() {
    try {
      const raw = localStorage.getItem(MARKS_KEY);
      return raw === null ? null : new Map(JSON.parse(raw));
    } catch { return null; }
  }
  function saveMarks() {
    try { localStorage.setItem(MARKS_KEY, JSON.stringify([...marks])); } catch {}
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

  // ---------- 1) "()" marker before a chat name ----------
  function collectMarks() {
    const found = new Map();
    const add = (name, count) => {
      const key = name || '?';
      found.set(key, Math.max(found.get(key) || 0, count));
    };

    // Primary method: inspect the ::before content on the room name
    document.querySelectorAll(ROOM_NAME_SEL).forEach((el) => {
      let c = '';
      try { c = getComputedStyle(el, '::before').content || ''; } catch {}
      c = c.replace(/^["']|["']$/g, '');
      const pm = c.match(/\(\s*(\d*)\s*\)/);
      if (!pm) return;
      add(el.textContent.replace(/\s+/g, ' ').trim(), pm[1] ? parseInt(pm[1], 10) : 1);
    });

    // Fallback: "()" is present as actual text
    const walker = textWalker(document.body);
    let n;
    while ((n = walker.nextNode())) {
      const m = n.nodeValue.match(MARK_RE);
      if (!m) continue;
      let name = n.nodeValue.replace(MARK_RE, '').trim();
      if (!name) {
        // "()" is in a separate element next to the chat name
        let el = n.parentElement;
        for (let i = 0; i < 3 && el && el !== document.body; i++) {
          const t = el.textContent.replace(/\s+/g, ' ').trim();
          if (t.length > 120) break;
          const rest = t.replace(MARK_RE, '').trim();
          if (rest) { name = rest; break; }
          el = el.parentElement;
        }
      }
      if (name.length > 100) continue; // Long text is unlikely to be a chat name
      add(name, m[1] ? parseInt(m[1], 10) : 1);
    }

    // Fallback: check for the marker in the page title
    if (found.size === 0 && MARK_RE.test(document.title)) {
      const m = document.title.match(MARK_RE);
      add(document.title.replace(MARK_RE, '').trim(), m[1] ? parseInt(m[1], 10) : 1);
    }
    return found;
  }

  function checkMarks() {
    const found = collectMarks();
    if (marksArmed) {
      for (const [key, count] of found) {
        if (count > (marks.get(key) || 0)) {
          ipcRenderer.send('mention', {
            text: key === '?' ? 'New mention' : 'Chat mention: ' + key,
          });
        }
      }
    }
    const changed = JSON.stringify([...found]) !== JSON.stringify([...marks]);
    marks = found; // When a marker disappears (chat read), a later mention can notify again
    if (changed) saveMarks();
  }

  // ---------- 2) configured nicknames ----------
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

    const storedMarks = loadMarks();
    marks = storedMarks || new Map();
    if (storedMarks === null) {
      marks = collectMarks();   // Ignore existing markers on startup
      saveMarks();
    } else {
      checkMarks();             // Detect mentions received while the client was closed or reloading
    }
    marksArmed = true;

    const pending = new Set();
    let timer = null;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const roots = [...pending]; pending.clear();
        roots.forEach(checkNames);
        checkMarks();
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

    // Style changes do not trigger DOM events, so check periodically
    setInterval(checkMarks, POLL_MS);

    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(schedule)
        .observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
  else init();
})();
