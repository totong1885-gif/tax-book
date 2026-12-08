// 장부 탭: 통장·카드 내역 가져오기 → 자동 분류 → 고치면 규칙으로 기억
import { esc, fmt, won, toast, download, toCsv, toInt, bindMoneyInputs } from '../util.js';
import { decodeBytes, parseTable, detectColumns, rowsToTransactions, parseDate, hash } from '../csv.js';
import { CATEGORIES, CAT, classify, addRule, learnKeyword, normalizeDesc, periodRange, inRange, summarize, isVatDeductible } from '../ledger.js';
import { upcoming } from '../schedule.js';
import { periodPicker, bindPeriodPicker } from './common.js';

const PAGE = 100;
const ui = { filter: 'all', q: '', limit: PAGE, pending: null, showAdd: false, showPaste: false };

const FILTERS = [
  ['all', '전체'], ['none', '미분류'], ['income', '수입'], ['expense', '비용'], ['exclude', '제외·개인'],
];

function catOptions(sel) {
  return CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
}

function matchesFilter(t) {
  const k = CAT[t.cat]?.kind || 'none';
  if (ui.filter === 'none' && k !== 'none') return false;
  if (ui.filter === 'income' && k !== 'income') return false;
  if (ui.filter === 'expense' && k !== 'expense' && k !== 'pension') return false;
  if (ui.filter === 'exclude' && k !== 'exclude') return false;
  if (ui.q && !normalizeDesc(t.desc).includes(normalizeDesc(ui.q)) && !String(Math.abs(t.amount)).includes(ui.q.replace(/,/g, ''))) return false;
  return true;
}

function pendingHtml(p) {
  const colSel = (key, label, allowNone = true) => `<label>${label}<select data-col="${key}">
    ${allowNone ? '<option value="-1">(없음)</option>' : ''}
    ${p.header.map((h, i) => `<option value="${i}" ${p.map[key] === i ? 'selected' : ''}>${esc(h || `${i + 1}번째 칸`)}</option>`).join('')}</select></label>`;
  const preview = p.result.txs.slice(0, 5);
  return `<section class="card">
    <h2>가져오기 확인 <small class="muted">${esc(p.name)}</small></h2>
    <div class="form">
      <label>이 내역은<select id="imp-kind">
        <option value="bank" ${p.map.kind === 'bank' ? 'selected' : ''}>통장 (입금·출금 칸이 따로 있음)</option>
        <option value="card" ${p.map.kind === 'card' ? 'selected' : ''}>카드 (금액 = 쓴 돈, − 는 취소)</option>
        <option value="signed" ${p.map.kind === 'signed' ? 'selected' : ''}>금액 부호 그대로 (+ 들어옴, − 나감)</option></select></label>
      <label>계좌·카드 이름 <small>(같은 파일을 다시 올려도 중복으로 안 들어가게 구분)</small><input id="imp-account" value="${esc(p.account)}" placeholder="예: 국민 사업자통장"></label>
      <div class="two">${colSel('date', '날짜 칸', false)}${p.map.kind === 'bank' ? colSel('in', '입금 칸') + colSel('out', '출금 칸') : colSel('amount', '금액 칸')}</div>
      <label>내용 칸 <small>(여러 칸이면 이어 붙임)</small><select id="imp-desc" multiple size="4">
        ${p.header.map((h, i) => `<option value="${i}" ${p.map.desc.includes(i) ? 'selected' : ''}>${esc(h || `${i + 1}번째 칸`)}</option>`).join('')}</select></label>
    </div>
    <p><b>${fmt(p.result.txs.length)}건</b> 읽음${p.result.skipped ? ` · 날짜·금액이 없는 ${fmt(p.result.skipped)}줄은 건너뜀` : ''}</p>
    <div class="rows">${preview.map((t) => `<div class="row"><span class="time">${t.date.slice(5)}</span><span class="who">${esc(t.desc)}</span><b class="${t.amount > 0 ? 'blue' : ''}">${t.amount > 0 ? '+' : ''}${fmt(t.amount)}</b></div>`).join('') || '<p class="warn-text">읽은 거래가 없습니다. 위 칸 선택을 바꿔 보세요.</p>'}</div>
    <div class="actions"><button class="btn primary big" id="imp-go" ${p.result.txs.length ? '' : 'disabled'}>${fmt(p.result.txs.length)}건 장부에 넣기</button><button class="btn" id="imp-cancel">취소</button></div>
  </section>`;
}

function rowHtml(t, settings) {
  const c = CAT[t.cat] || CAT.none;
  const showVat = settings.taxType === 'general' && c.kind === 'expense';
  return `<div class="row tx ${c.kind === 'none' ? 'unclassified' : ''} ${c.kind === 'exclude' ? 'excluded' : ''}" data-id="${t.id}">
    <span class="time">${t.date.slice(2).replace(/-/g, '.')}</span>
    <span class="who">${esc(t.desc)}<small>${esc(t.account || (t.source === 'manual' ? '직접 입력' : ''))}${t.catBy === 'mine' ? ' · 내 규칙' : t.catBy === 'auto' && c.kind !== 'none' ? ' · 자동' : ''}</small></span>
    <b class="amt ${t.amount > 0 ? 'blue' : ''}">${t.amount > 0 ? '+' : ''}${fmt(t.amount)}</b>
    <span class="tx-tools">
      <select data-cat aria-label="분류">${catOptions(t.cat)}</select>
      ${showVat ? `<label class="vat-chk" title="세금계산서·카드영수증 등 증빙이 있어 부가세 매입세액을 공제받는 거래"><input type="checkbox" data-vat ${isVatDeductible(t) ? 'checked' : ''}>부가세 공제</label>` : ''}
      <button class="btn sq" data-del aria-label="삭제">✕</button>
    </span></div>`;
}

export async function render(main, ctx) {
  const settings = await ctx.settings();
  const [txs, rules] = await Promise.all([ctx.db.allTx(), ctx.db.getRules()]);
  const range = periodRange(ctx.state.year, ctx.state.period);
  const inPeriod = txs.filter((t) => inRange(t, range));
  const sum = summarize(inPeriod);
  const shown = inPeriod.filter(matchesFilter);
  const next = upcoming(settings, new Date(), 1)[0];

  main.innerHTML = `
    ${next ? `<a class="card next-due ${next.dday <= 7 ? 'warn' : ''}" href="#schedule"><span>다음 마감</span><b>${esc(next.title)}</b><span>${Number(next.date.slice(5, 7))}월 ${Number(next.date.slice(8))}일 · ${next.dday === 0 ? '오늘' : `D-${next.dday}`}</span></a>` : ''}
    ${periodPicker(ctx.state)}
    <section class="card">
      <h2>${esc(range.label)} 장부 요약</h2>
      <div class="stats">
        <div><span>수입</span><b class="blue">${won(sum.income)}</b></div>
        <div><span>비용</span><b>${won(sum.expense)}</b></div>
        <div><span>이익(추정)</span><b>${won(sum.profit)}</b></div>
      </div>
      ${sum.noneCount ? `<p class="warn-text">미분류 ${fmt(sum.noneCount)}건 (들어온 돈 ${won(sum.noneIn)}, 나간 돈 ${won(sum.noneOut)}) — 분류해야 세금 계산에 들어갑니다. <button class="btn" data-filter="none">미분류만 보기</button></p>` : ''}
      ${sum.expenses.length ? `<details class="fold"><summary><span class="fold-title">비용 내역</span></summary>
        <div class="rows">${sum.expenses.map((e) => `<div class="row"><span class="who">${esc(e.label)}</span><b>${won(e.amount)}</b></div>`).join('')}
        ${sum.pension ? `<div class="row"><span class="who">국민연금 <small>비용 아님 · 종소세 소득공제로 반영</small></span><b>${won(sum.pension)}</b></div>` : ''}</div></details>` : ''}
    </section>

    ${ui.pending ? pendingHtml(ui.pending) : `
    <section class="card">
      <h2>내역 가져오기</h2>
      <p class="small muted">인터넷뱅킹·카드사 홈페이지에서 <b>거래내역을 CSV(또는 엑셀)로 내려받아</b> 올리세요. 엑셀 파일(.xlsx)은 엑셀에서 표를 복사해 아래 '붙여넣기'를 쓰면 됩니다. 파일은 이 기기 밖으로 나가지 않습니다.</p>
      <div class="actions">
        <label class="btn primary big">📂 파일 올리기<input type="file" id="file" accept=".csv,.txt,.tsv,text/csv,.xls,.xlsx" hidden multiple></label>
        <button class="btn big" id="paste-toggle">📋 붙여넣기</button>
        <button class="btn big" id="add-toggle">✏️ 직접 입력</button>
      </div>
      ${ui.showPaste ? `<div class="form"><label>엑셀·홈택스 표를 복사해 붙여넣기 (제목 줄 포함)<textarea id="paste" rows="6" placeholder="거래일자	적요	출금액	입금액 ..."></textarea></label><button class="btn primary" id="paste-go">읽기</button></div>` : ''}
      ${ui.showAdd ? `<div class="form add-form">
        <div class="two"><label>날짜<input type="date" id="m-date" value="${new Date().toISOString().slice(0, 10)}"></label>
        <label>금액 (부가세 포함)<input id="m-amount" inputmode="numeric" data-money placeholder="0"></label></div>
        <label>내용<input id="m-desc" placeholder="예: 현금 매출, 거래처 이름"></label>
        <div class="two"><label>종류<select id="m-dir"><option value="out">나간 돈 (비용)</option><option value="in">들어온 돈 (수입)</option></select></label>
        <label>분류<select id="m-cat"><option value="">자동</option>${catOptions('')}</select></label></div>
        <button class="btn primary" id="m-save">추가</button></div>` : ''}
    </section>`}

    <section class="card">
      <h2>거래 ${fmt(shown.length)}건 <small class="muted">/ ${esc(range.label)} ${fmt(inPeriod.length)}건</small></h2>
      <div class="chips wrap">${FILTERS.map(([id, label]) => `<button class="chip ${ui.filter === id ? 'on' : ''}" data-filter="${id}">${label}</button>`).join('')}</div>
      <div class="form"><input id="q" type="search" placeholder="내용·금액 검색" value="${esc(ui.q)}"></div>
      <div class="rows txs">${shown.slice(0, ui.limit).map((t) => rowHtml(t, settings)).join('') || '<p class="muted">거래가 없습니다. 위에서 통장·카드 내역을 가져오세요.</p>'}</div>
      ${shown.length > ui.limit ? `<button class="btn full" id="more">${fmt(shown.length - ui.limit)}건 더 보기</button>` : ''}
      <div class="actions"><button class="btn" id="export">⬇️ 이 기간 장부 엑셀(CSV)로 받기</button></div>
      ${rules.length ? `<p class="small muted">내가 가르친 분류 규칙 ${fmt(rules.length)}개 — 다음에 가져오는 내역에도 자동 적용됩니다. (설정 탭에서 관리)</p>` : ''}
    </section>`;

  bindPeriodPicker(main, ctx);
  bindMoneyInputs(main);
  main.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { ui.filter = b.dataset.filter; ui.limit = PAGE; ctx.refresh(); }));
  main.querySelector('#q')?.addEventListener('change', (e) => { ui.q = e.target.value.trim(); ui.limit = PAGE; ctx.refresh(); });
  main.querySelector('#more')?.addEventListener('click', () => { ui.limit += PAGE * 2; ctx.refresh(); });
  main.querySelector('#paste-toggle')?.addEventListener('click', () => { ui.showPaste = !ui.showPaste; ui.showAdd = false; ctx.refresh(); });
  main.querySelector('#add-toggle')?.addEventListener('click', () => { ui.showAdd = !ui.showAdd; ui.showPaste = false; ctx.refresh(); });

  // ---------- 가져오기 ----------
  const startPending = (name, text) => {
    const rows = parseTable(text);
    const map = detectColumns(rows);
    if (map.headerRow < 0) {
      toast('날짜·금액 칸을 찾지 못했습니다. 제목 줄(거래일자, 출금액 등)까지 포함됐는지 확인하세요', 'error');
      return;
    }
    const account = name.replace(/\.[^.]+$/, '').replace(/[_\-\s]*\d{6,}.*$/, '').slice(0, 30);
    ui.pending = { name, rows, header: map.header, map, account, result: rowsToTransactions(rows, map, { account }) };
    ctx.refresh();
  };
  main.querySelector('#file')?.addEventListener('change', async (e) => {
    const files = [...e.target.files];
    for (const f of files) {
      if (/\.xlsx?$/i.test(f.name)) {
        toast('엑셀 파일은 바로 못 읽습니다. 엑셀에서 표 전체를 복사해 "붙여넣기"에 넣거나, CSV로 저장해 올려 주세요', 'error');
        ui.showPaste = true; ctx.refresh();
        return;
      }
    }
    if (files[0]) startPending(files[0].name, decodeBytes(await files[0].arrayBuffer()));
  });
  main.querySelector('#paste-go')?.addEventListener('click', () => {
    const v = main.querySelector('#paste').value;
    if (!v.trim()) { toast('붙여 넣은 내용이 없습니다', 'error'); return; }
    startPending('붙여넣기', v);
  });
  if (ui.pending) {
    const p = ui.pending;
    const recompute = () => { p.result = rowsToTransactions(p.rows, p.map, { account: p.account, source: p.map.kind === 'card' ? 'card' : 'bank' }); ctx.refresh(); };
    main.querySelector('#imp-kind').addEventListener('change', (e) => {
      p.map.kind = e.target.value;
      if (p.map.kind === 'bank' && (p.map.in < 0 || p.map.out < 0)) { p.map.in = p.map.in < 0 ? p.map.amount : p.map.in; }
      if (p.map.kind !== 'bank' && p.map.amount < 0) p.map.amount = p.map.out >= 0 ? p.map.out : p.map.in;
      recompute();
    });
    main.querySelector('#imp-account').addEventListener('change', (e) => { p.account = e.target.value.trim(); recompute(); });
    main.querySelectorAll('[data-col]').forEach((s) => s.addEventListener('change', () => { p.map[s.dataset.col] = Number(s.value); recompute(); }));
    main.querySelector('#imp-desc').addEventListener('change', (e) => { p.map.desc = [...e.target.selectedOptions].map((o) => Number(o.value)); recompute(); });
    main.querySelector('#imp-cancel').addEventListener('click', () => { ui.pending = null; ctx.refresh(); });
    main.querySelector('#imp-go').addEventListener('click', async () => {
      const items = p.result.txs.map((t) => { const c = classify(t, rules); return { ...t, cat: c.cat, catBy: c.by }; });
      const r = await ctx.db.addTx(items);
      const auto = items.filter((t) => t.cat !== 'none').length;
      ui.pending = null;
      // 가져온 거래가 있는 해로 이동
      const years = [...new Set(items.map((t) => Number(t.date.slice(0, 4))))];
      if (years.length && !years.includes(ctx.state.year)) ctx.state.year = Math.max(...years);
      toast(`${fmt(r.added)}건 추가${r.skipped ? `, 이미 있던 ${fmt(r.skipped)}건은 건너뜀` : ''} · 자동 분류 ${fmt(auto)}건`);
      ctx.refresh();
    });
  }

  // ---------- 직접 입력 ----------
  main.querySelector('#m-save')?.addEventListener('click', async () => {
    const date = parseDate(main.querySelector('#m-date').value);
    const amt = Math.abs(toInt(main.querySelector('#m-amount').value));
    const desc = main.querySelector('#m-desc').value.trim() || '(직접 입력)';
    if (!date || !amt) { toast('날짜와 금액을 넣어 주세요', 'error'); return; }
    const amount = main.querySelector('#m-dir').value === 'in' ? amt : -amt;
    const pick = main.querySelector('#m-cat').value;
    const t = { id: 'm' + hash(`${date}|${desc}|${amount}|${Date.now()}`), date, desc, amount, source: 'manual', account: '' };
    const c = pick ? { cat: pick, by: 'user' } : classify(t, rules);
    await ctx.db.putTx([{ ...t, cat: c.cat, catBy: c.by }]);
    toast('추가했습니다');
    ctx.refresh();
  });

  // ---------- 분류 고치기 ----------
  const byId = new Map(txs.map((t) => [t.id, t]));
  main.querySelectorAll('.tx').forEach((row) => {
    const t = byId.get(row.dataset.id);
    row.querySelector('[data-cat]').addEventListener('change', async (e) => {
      const cat = e.target.value;
      const newRules = addRule(rules, t.desc, t.amount, cat);
      await ctx.db.saveRules(newRules);
      const updated = [{ ...t, cat, catBy: 'user', vat: undefined }];
      const kw = learnKeyword(t.desc);
      const same = txs.filter((o) => o.id !== t.id && o.catBy !== 'user' && o.cat !== cat && Math.sign(o.amount) === Math.sign(t.amount) && normalizeDesc(o.desc).includes(kw));
      if (same.length && confirm(`'${kw}' 거래 ${same.length}건도 '${CAT[cat].label}'(으)로 바꿀까요?`)) {
        updated.push(...same.map((o) => ({ ...o, cat, catBy: 'mine' })));
      }
      await ctx.db.putTx(updated);
      toast(`'${CAT[cat].label}'(으)로 분류${updated.length > 1 ? ` (${updated.length}건)` : ''} · 다음부터 자동`);
      ctx.refresh();
    });
    row.querySelector('[data-vat]')?.addEventListener('change', async (e) => {
      await ctx.db.putTx([{ ...t, vat: e.target.checked }]);
      ctx.refresh();
    });
    row.querySelector('[data-del]').addEventListener('click', async () => {
      if (!confirm(`${t.date} ${t.desc} ${fmt(t.amount)}원을 장부에서 지울까요?`)) return;
      await ctx.db.deleteTx([t.id]);
      ctx.refresh();
    });
  });

  main.querySelector('#export')?.addEventListener('click', () => {
    const rows = [['날짜', '내용', '계좌·카드', '들어온 돈', '나간 돈', '분류', '부가세 매입공제']];
    for (const t of [...inPeriod].sort((a, b) => a.date.localeCompare(b.date))) {
      rows.push([t.date, t.desc, t.account || '', t.amount > 0 ? t.amount : '', t.amount < 0 ? -t.amount : '', CAT[t.cat]?.label || '', isVatDeductible(t) ? 'O' : '']);
    }
    rows.push([], ['분류', '합계']);
    rows.push(['수입', sum.income], ...sum.expenses.map((e) => [e.label, e.amount]), ['비용 합계', sum.expense], ['이익(추정)', sum.profit]);
    download(`장부_${range.label.replace(/\s/g, '')}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  });
}
