// Monitors per-room mention counters so unopened rooms can trigger notifications.
const { ipcRenderer } = require('electron');

(function () {
  if (location.hostname !== 'kordusclient.com') return;
  if (/^\/(login|callback)/.test(location.pathname)) return; // Login page

  const ROOM_SELECTOR = 'chat-room-button[data-room]';
  const ACTIVE_POLL_MS = 3000;
  const INACTIVE_POLL_MS = 30000;
  const ACTIVE_WINDOW_MS = 5 * 60 * 1000;
  const STARTUP_STABLE_MS = 10 * 1000;

  let armed = false;
  let lastStartupChangeAt = Date.now();
  const rooms = new Map();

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
      if (!armed) lastStartupChangeAt = now;
      rooms.set(id, {
        unread,
        mentions,
        lastActivity: active ? now : 0,
        nextPollAt: now + (active ? ACTIVE_POLL_MS : INACTIVE_POLL_MS),
      });
      return;
    }

    const mentionDelta = mentions - state.mentions;
    if (!armed && (unread !== state.unread || mentions !== state.mentions)) {
      lastStartupChangeAt = now;
    }
    if (unread > state.unread || mentionDelta > 0) state.lastActivity = now;
    if (armed && mentionDelta > 0) {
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
    if (!armed && document.querySelector(ROOM_SELECTOR)
      && now - lastStartupChangeAt >= STARTUP_STABLE_MS) armed = true;
  }

  // ---------- startup ----------
  function init() {
    pollRooms();

    setInterval(pollRooms, 1000);
    new MutationObserver(processRoomMutations).observe(document.body, {
      attributes: true,
      attributeFilter: ['data-unread', 'data-mentions'],
      attributeOldValue: true,
      subtree: true,
    });
  }

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init);
  else init();
})();
