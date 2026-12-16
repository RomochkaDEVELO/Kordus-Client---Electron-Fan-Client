const $ = (id) => document.getElementById(id);
const messagesEl = $('messages');
const emptyEl = $('empty');

function render(messages) {
  messagesEl.replaceChildren();
  emptyEl.hidden = messages.length > 0;

  [...messages].reverse().forEach((message) => {
    const card = document.createElement('article');
    card.className = 'message';

    const meta = document.createElement('div');
    meta.className = 'meta';

    const author = document.createElement('span');
    author.className = 'author';
    author.textContent = message.author;

    const room = document.createElement('span');
    room.textContent = message.room;

    const time = document.createElement('time');
    time.dateTime = new Date(message.removedAt).toISOString();
    time.textContent = new Date(message.removedAt).toLocaleString();

    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = message.text;

    meta.append(author, room, time);
    card.append(meta, text);
    messagesEl.append(card);
  });
}

$('clear').addEventListener('click', () => window.deletedMessages.clear());
window.deletedMessages.onUpdate(render);
window.deletedMessages.get().then(render);
