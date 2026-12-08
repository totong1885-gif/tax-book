import * as db from './db.js';
import { toast, esc, thisYear } from './util.js';
import * as ledger from './views/ledger.js';
import * as vat from './views/vat.js';
import * as income from './views/income.js';
import * as schedule from './views/schedule.js';
import * as settingsView from './views/settings.js';

const TABS = [
  { id: 'ledger', label: '장부', icon: '📒', view: ledger },
  { id: 'vat', label: '부가세', icon: '🧾', view: vat },
  { id: 'income', label: '종소세', icon: '💰', view: income },
  { id: 'schedule', label: '일정', icon: '📅', view: schedule },
  { id: 'settings', label: '설정', icon: '⚙️', view: settingsView },
];

let current = 'ledger';
let queue = Promise.resolve();
let bizName = '';

const ctx = {
  db,
  toast,
  // 탭 사이에 공유하는 선택: 연도, 기간(year|h1|h2|m1~m12)
  state: { year: thisYear(), period: 'year' },
  go(tab) { location.hash = tab; },
  refresh() { return render(); },
  refreshChrome() { return ctx.settings().then(renderChrome); },
  async settings() {
    const s = await db.getSettings();
    bizName = s.bizName || '';
    return s;
  },
};

function tabFromHash() {
  const h = location.hash.replace('#', '');
  return TABS.some((t) => t.id === h) ? h : 'ledger';
}

function renderChrome() {
  document.getElementById('nav').innerHTML = TABS.map((t) => `
    <a href="#${t.id}" class="tab ${t.id === current ? 'active' : ''}" ${t.id === current ? 'aria-current="page"' : ''}>
      <span class="tab-icon" aria-hidden="true">${t.icon}</span><span>${t.label}</span></a>`).join('');
  document.getElementById('date').textContent = bizName;
}

function render() {
  const run = async () => {
    current = tabFromHash();
    await ctx.settings();
    renderChrome();
    const main = document.getElementById('main');
    try {
      await TABS.find((t) => t.id === current).view.render(main, ctx);
    } catch (e) {
      console.error(e);
      main.innerHTML = `<div class="card error-card"><h2>화면을 표시하지 못했습니다</h2>
        <p>잠시 후 다시 시도해 주세요. 계속되면 설정에서 백업 파일을 받아 두세요.</p>
        <p class="small muted">${esc(e?.message || e)}</p><button class="btn primary" id="retry">다시 시도</button></div>`;
      document.getElementById('retry')?.addEventListener('click', () => render());
    }
  };
  queue = queue.then(run, run);
  return queue;
}

window.addEventListener('error', (e) => { console.error(e.error || e.message); toast('문제가 생겼지만 계속 사용할 수 있습니다', 'error'); });
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('처리 중 문제가 생겼습니다: ' + (e.reason?.message || '알 수 없음'), 'error'); e.preventDefault(); });
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); render(); });

(async function start() {
  try {
    if (await db.isMemoryMode()) document.getElementById('memwarn').hidden = false;
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  } catch (e) { console.warn(e); }
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('서비스워커 등록 실패', e));
  }
})();
