// Runs inside kordusclient.com and detects configured nicknames in mention elements.
const { ipcRenderer } = require('electron');

(function () {
  if (location.hostname !== 'kordusclient.com') return;
  if (/^\/(login|callback)/.test(location.pathname)) return; // Login page

  const SKIP_TAGS = /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/;
  const MENTION_SELECTOR = 'span.userLink.mention.memention';
  const ROOM_SELECTOR = 'chat-room-button[data-room]';
  const ACTIVE_POLL_MS = 3000;
  const INACTIVE_POLL_MS = 30000;
  const ACTIVE_WINDOW_MS = 5 * 60 * 1000;

  let cfg = { names: [] };
  let re = null;
  let armed = false;
  const processedMatches = new WeakMap();
  const rooms = new Map();
  const pendingCounterMentions = new Map();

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
      const mention = n.parentElement.closest(MENTION_SELECTOR);
      if (!mention) continue;
      const mentionText = mention.textContent.trim();
      const hit = re.exec(mentionText);
      if (!hit) continue;
      if (processedMatches.get(mention) === mentionText) continue;
      processedMatches.set(mention, mentionText);
      const activeRoom = document.querySelector(`${ROOM_SELECTOR}[selected]`);
      const roomId = activeRoom && activeRoom.getAttribute('data-room');
      const pending = roomId && pendingCounterMentions.get(roomId);
      if (pending > 0) {
        if (pending === 1) pendingCounterMentions.delete(roomId);
        else pendingCounterMentions.set(roomId, pending - 1);
        continue;
      }
      const ctx = contextOf(n, hit[0].length);
      if (!ctx) continue;
      const key = ctx.textContent.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (armed) ipcRenderer.send('mention', { text: key });
    }
  }

  function parseCount(value) {
    const count = Number.parseInt(value, 10);
    return Number.isFinite(count) ? Math.max(0, count) : 0;
  }

  function readCount(el, attribute) {
    return parseCount(el.getAttribute(attribute));
  }

  function updateRoom(el, unread, mentions, now) {
    const id = el.getAttribute('data-room');
    if (!id) return;

    let state = rooms.get(id);
    if (!state) {
      const active = unread > 0 || mentions > 0;
      rooms.set(id, {
        unread,
        mentions,
        lastActivity: active ? now : 0,
        nextPollAt: now + (active ? ACTIVE_POLL_MS : INACTIVE_POLL_MS),
      });
      return;
    }

    const mentionDelta = mentions - state.mentions;
    if (unread > state.unread || mentionDelta > 0) state.lastActivity = now;
    if (armed && mentionDelta > 0) {
      const pending = pendingCounterMentions.get(id) || 0;
      pendingCounterMentions.set(id, pending + mentionDelta);
      const roomName = el.querySelector('.name')?.textContent.trim() || 'a chat';
      const text = mentionDelta === 1
        ? `New mention in ${roomName}`
        : `${mentionDelta} new mentions in ${roomName}`;
      ipcRenderer.send('mention', { text });
    }

    state.unread = unread;
    state.mentions = mentions;
    const active = state.lastActivity > 0 && now - state.lastActivity < ACTIVE_WINDOW_MS;
    state.nextPollAt = now + (active ? ACTIVE_POLL_MS : INACTIVE_POLL_MS);
  }

  function sampleRoom(el, now = Date.now()) {
    updateRoom(el, readCount(el, 'data-unread'), readCount(el, 'data-mentions'), now);
  }

  function processRoomMutations(muts) {
    const changes = new Map();
    for (const mutation of muts) {
      const el = mutation.target;
      if (!el.matches(ROOM_SELECTOR)) continue;
      let attributes = changes.get(el);
      if (!attributes) { attributes = new Map(); changes.set(el, attributes); }
      const records = attributes.get(mutation.attributeName) || [];
      records.push(mutation);
      attributes.set(mutation.attributeName, records);
    }

    const now = Date.now();
    for (const [el, attributes] of changes) {
      const id = el.getAttribute('data-room');
      const state = id && rooms.get(id);
      if (!state) { sampleRoom(el, now); continue; }

      let unread = state.unread;
      let mentions = state.mentions;
      for (const [attribute, records] of attributes) {
        records.forEach((record, index) => {
          const nextValue = index + 1 < records.length
            ? records[index + 1].oldValue
            : el.getAttribute(attribute);
          if (attribute === 'data-unread') unread = parseCount(nextValue);
          else if (attribute === 'data-mentions') mentions = parseCount(nextValue);
          updateRoom(el, unread, mentions, now);
        });
      }
    }
  }

  function pollRooms() {
    const now = Date.now();
    document.querySelectorAll(ROOM_SELECTOR).forEach((el) => {
      const id = el.getAttribute('data-room');
      const state = id && rooms.get(id);
      if (!state || now >= state.nextPollAt) sampleRoom(el, now);
    });
  }

  // ---------- startup ----------
  async function init() {
    try { cfg = await ipcRenderer.invoke('get-settings'); } catch {}
    buildRe();
    ipcRenderer.on('settings-changed', (_e, c) => { cfg = c; buildRe(); });

    pollRooms();
    checkNames(document.body);
    armed = true;

    setInterval(pollRooms, 1000);
    new MutationObserver(processRoomMutations).observe(document.body, {
      attributes: true,
      attributeFilter: ['data-unread', 'data-mentions'],
      attributeOldValue: true,
      subtree: true,
    });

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
