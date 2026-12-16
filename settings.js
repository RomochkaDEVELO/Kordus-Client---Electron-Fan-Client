const $ = (id) => document.getElementById(id);

function read() {
  return {
    names: $('names').value.split('\n'),
    notifyMode: $('notifyMode').value,
    toastSeconds: $('toastSeconds').value,
    onlyWhenUnfocused: $('onlyWhenUnfocused').checked,
    sound: $('sound').checked,
    autostart: $('autostart').checked,
    startHidden: $('startHidden').checked,
    refreshMinutes: $('refreshMinutes').value,
  };
}

async function load() {
  const s = await window.api.get();
  $('names').value = s.names.join('\n');
  $('notifyMode').value = s.notifyMode;
  $('toastSeconds').value = s.toastSeconds;
  $('onlyWhenUnfocused').checked = s.onlyWhenUnfocused;
  $('sound').checked = s.sound;
  $('autostart').checked = s.autostart;
  $('startHidden').checked = s.startHidden;
  $('refreshMinutes').value = s.refreshMinutes;
}

async function save() {
  await window.api.set(read());
  $('status').textContent = 'Сохранено';
  setTimeout(() => ($('status').textContent = ''), 1500);
}

$('save').addEventListener('click', save);
// Тест показывает уведомление с уже выбранными настройками
$('test').addEventListener('click', async () => { await save(); window.api.test(); });
load();
