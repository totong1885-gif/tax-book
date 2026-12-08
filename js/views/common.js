// 여러 탭이 같이 쓰는 조각: 연도·기간 선택
import { thisYear } from '../util.js';

export function yearOptions(sel) {
  const y = thisYear();
  const ys = [];
  for (let v = y + 1; v >= y - 5; v--) ys.push(v);
  if (!ys.includes(sel)) ys.push(sel);
  return ys.map((v) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${v}년</option>`).join('');
}

export function periodPicker(state, { months = true } = {}) {
  const p = state.period;
  const chip = (id, label) => `<button class="chip ${p === id ? 'on' : ''}" data-period="${id}" aria-pressed="${p === id}">${label}</button>`;
  return `<div class="selector period">
    <select id="year" aria-label="연도">${yearOptions(state.year)}</select>
    <div class="chips">${chip('year', '1년')}${chip('h1', '1~6월')}${chip('h2', '7~12월')}</div>
    ${months ? `<select id="month" aria-label="월"><option value="">월별</option>${Array.from({ length: 12 }, (_, i) => `<option value="m${i + 1}" ${p === `m${i + 1}` ? 'selected' : ''}>${i + 1}월</option>`).join('')}</select>` : ''}
  </div>`;
}

export function bindPeriodPicker(root, ctx) {
  root.querySelector('#year')?.addEventListener('change', (e) => { ctx.state.year = Number(e.target.value); ctx.refresh(); });
  root.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => { ctx.state.period = b.dataset.period; ctx.refresh(); }));
  root.querySelector('#month')?.addEventListener('change', (e) => { if (e.target.value) { ctx.state.period = e.target.value; ctx.refresh(); } });
}

/** 결과 표 한 줄 */
export const line = (label, value, cls = '') => `<div class="row ${cls}"><span class="who">${label}</span><b>${value}</b></div>`;

/**
 * 계산 화면 입력칸. book = 장부에서 가져온 값(없으면 null). 사용자가 고친 값은 saved에 저장된다.
 * type: money | count | check | select
 */
export function field(f, values, saved) {
  const v = values[f.id];
  const edited = f.book !== undefined && f.book !== null && Object.prototype.hasOwnProperty.call(saved, f.id);
  const bookNote = f.book !== undefined && f.book !== null
    ? `<small class="book">장부: ${fmtWon(f.book)}${edited ? ` · <button type="button" class="linkish" data-reset="${f.id}">장부값으로</button>` : ''}</small>` : '';
  if (f.type === 'check') {
    return `<label class="check"><input type="checkbox" data-field="${f.id}" ${v ? 'checked' : ''}> ${f.label}${f.hint ? ` <small>${f.hint}</small>` : ''}</label>`;
  }
  if (f.type === 'select') {
    return `<label>${f.label}<select data-field="${f.id}">${f.options.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${f.hint ? `<small>${f.hint}</small>` : ''}</label>`;
  }
  const money = f.type !== 'count';
  return `<label class="${edited ? 'edited' : ''}">${f.label}${f.hint ? ` <small>${f.hint}</small>` : ''}
    <input data-field="${f.id}" inputmode="numeric" ${money ? 'data-money' : ''} value="${money ? Number(v || 0).toLocaleString('ko-KR') : Number(v || 0)}">${bookNote}</label>`;
}

const fmtWon = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;

/** 입력칸 연결: 바꿀 때마다 저장 + 결과만 다시 그림 */
export function bindFields(root, { key, saved, values, ctx, recalc }) {
  const save = () => ctx.db.kvSet(key, saved);
  root.querySelectorAll('[data-field]').forEach((el) => {
    const id = el.dataset.field;
    const read = () => {
      if (el.type === 'checkbox') return el.checked;
      if (el.tagName === 'SELECT') return el.value;
      const n = Number(String(el.value).replace(/[^\d-]/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
      if (el.dataset.money !== undefined) {
        const raw = el.value.replace(/[^\d]/g, '');
        el.value = raw ? Number(raw).toLocaleString('ko-KR') : '';
      }
      saved[id] = read();
      values[id] = saved[id];
      save();
      recalc();
    });
  });
  root.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
    delete saved[b.dataset.reset];
    await save();
    ctx.refresh();
  }));
}
