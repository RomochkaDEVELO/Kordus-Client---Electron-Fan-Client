const list = document.getElementById('list');
const MAX_CARDS = 4;

function report() {
  window.toastApi.size(list.children.length ? list.offsetHeight : 0);
}

function removeCard(card) {
  if (card.dataset.removing) return;
  card.dataset.removing = '1';
  clearTimeout(card._timer);
  card.classList.add('out');
  setTimeout(() => { card.remove(); report(); }, 200);
}

function addCard({ title, body, seconds }) {
  while (list.children.length >= MAX_CARDS) removeCard(list.children[0]);

  const card = document.createElement('div');
  card.className = 'card';

  const logo = document.createElement('div');
  logo.className = 'logo';
  logo.textContent = 'K';

  const txt = document.createElement('div');
  txt.className = 'txt';
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = title;           // textContent: текст с сайта не исполняется как HTML
  const b = document.createElement('div');
  b.className = 'body';
  b.textContent = body;
  txt.append(t, b);

  const x = document.createElement('button');
  x.className = 'x';
  x.textContent = '×';
  x.addEventListener('click', (e) => { e.stopPropagation(); removeCard(card); });

  card.append(logo, txt, x);
  card.addEventListener('click', () => { window.toastApi.click(); removeCard(card); });

  const arm = (ms) => { clearTimeout(card._timer); card._timer = setTimeout(() => removeCard(card), ms); };
  card.addEventListener('mouseenter', () => clearTimeout(card._timer)); // под курсором не исчезает
  card.addEventListener('mouseleave', () => arm(2000));
  arm((seconds || 7) * 1000);

  list.appendChild(card);
  report();
}

window.toastApi.onToast(addCard);
