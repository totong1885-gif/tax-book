// 부가세 탭: 장부 값으로 미리 채우고, 홈택스 조회값으로 고쳐 쓰면 바로 다시 계산
import { esc, won } from '../util.js';
import { calcVatGeneral, calcVatSimple, RULES } from '../tax.js';
import { periodRange, bookFigures } from '../ledger.js';
import { yearOptions, field, bindFields, line } from './common.js';

const half = (state) => (state.period === 'h2' ? 'h2' : state.period === 'h1' ? 'h1' : new Date().getMonth() < 6 ? 'h2' : 'h1');

function creditsHtml(credits) {
  return credits.filter((c) => c.amount > 0).map((c) => line(`− ${esc(c.label)}${c.unconfirmed ? ' <small class="warn-text">법 개정 확정 전 값</small>' : ''}`, won(c.amount))).join('');
}

function resultGeneral(r, label) {
  const pay = r.payable;
  return `<div class="result ${pay > 0 ? '' : 'refund'}">
    <span>${esc(label)} ${pay >= 0 ? '낼 부가세(추정)' : '돌려받을 부가세(추정)'}</span><b>${won(Math.abs(pay))}</b></div>
    <div class="rows">
      ${line('매출세액 (매출 공급가액 ' + won(r.sales.supply) + ' × 10%)', won(r.sales.vat))}
      ${line('− 매입세액 (매입 공급가액 ' + won(r.purchase.supply) + ' × 10%)', won(r.purchase.vat))}
      ${creditsHtml(r.credits)}
      ${r.prepaid ? line('− 예정고지로 이미 낸 세액', won(r.prepaid)) : ''}
      ${line('납부(환급)할 세액', won(pay), 'total')}
    </div>`;
}

function resultSimple(r, year) {
  if (r.exempt) {
    return `<div class="result refund"><span>${year}년 공급대가 ${won(r.salesTotal)} — 4,800만 원 미만</span><b>납부 면제</b></div>
      <p class="small">낼 세금은 없지만 <b>신고는 해야 합니다</b> (1월 25일까지).${r.prepaid ? ` 예정부과로 낸 ${won(r.prepaid)}은 돌려받습니다.` : ''}</p>`;
  }
  return `<div class="result"><span>${year}년 낼 부가세(추정)</span><b>${won(Math.max(0, r.payable))}</b></div>
    <div class="rows">
      ${line(`매출 ${won(r.salesTotal)} × 부가가치율 ${Math.round(r.industry.rate * 100)}% × 10%`, won(r.computed))}
      ${creditsHtml(r.credits)}
      ${r.creditCut ? line('<small>공제가 세액보다 많아 잘린 금액 (간이과세자는 환급 없음)</small>', won(r.creditCut)) : ''}
      ${r.prepaid ? line('− 예정부과로 이미 낸 세액', won(r.prepaid)) : ''}
      ${line('납부할 세액', won(Math.max(0, r.payable)), 'total')}
    </div>
    ${r.overThreshold ? '<p class="warn-text">매출이 1억 400만 원 이상이면 다음 해 7월부터 일반과세자로 바뀝니다.</p>' : ''}`;
}

export async function render(main, ctx) {
  const settings = await ctx.settings();
  const txs = await ctx.db.allTx();
  const year = ctx.state.year;

  if (settings.taxType === 'exempt') {
    const b = bookFigures(txs, periodRange(year, 'year'), 'exempt');
    main.innerHTML = `<section class="card"><h2>면세사업자</h2>
      <p>면세사업자는 부가세를 내지 않습니다. 대신 <b>다음 해 2월 10일까지 사업장현황신고</b>를 합니다.</p>
      <div class="rows">${line(`${year}년 장부 수입`, won(b.revenue))}</div>
      <p class="small muted">과세유형이 다르면 설정 탭에서 바꾸세요.</p></section>`;
    return;
  }

  const general = settings.taxType === 'general';
  const h = half(ctx.state);
  const range = periodRange(year, general ? h : 'year');
  const book = bookFigures(txs, range, settings.taxType);
  const key = general ? `vat-${year}-${h}` : `vat-${year}-simple`;
  const saved = await ctx.db.kvGet(key, {});
  const defaults = { salesTotal: book.salesTotal, purchaseTotal: book.vatPurchaseTotal, cardSales: 0, prepaid: 0, cardCreditUsed: 0, eFile: true, industry: settings.industry };
  const values = { ...defaults, ...saved };

  const fields = [
    { id: 'salesTotal', label: '매출 합계 (부가세 포함)', book: book.salesTotal, hint: '홈택스 조회 합계(세금계산서+카드+현금영수증+기타 현금매출)가 더 정확합니다' },
    { id: 'cardSales', label: '그중 카드·현금영수증·간편결제 매출', hint: '홈택스 > 조회 > 신용카드 매출자료·현금영수증 매출내역' },
    { id: 'purchaseTotal', label: general ? '공제받을 매입 합계 (부가세 포함)' : '세금계산서·카드 등으로 받은 매입 합계', book: book.vatPurchaseTotal, hint: '장부에서 "부가세 공제"에 체크된 비용' },
    ...(general && h === 'h2' ? [{ id: 'cardCreditUsed', label: '1기에 이미 받은 카드 매출세액공제', hint: '연 한도 계산용' }] : []),
    ...(!general ? [{ id: 'industry', type: 'select', label: '업종 (부가가치율)', options: Object.entries(RULES.industries).map(([k, v]) => [k, `${v.label} ${Math.round(v.rate * 100)}%`]) }] : []),
    { id: 'prepaid', label: general ? '예정고지로 이미 낸 세액' : '7월 예정부과로 이미 낸 세액' },
    { id: 'eFile', type: 'check', label: '홈택스로 직접 전자신고', hint: '전자신고세액공제 1만 원' },
  ];

  const calc = () => (general
    ? calcVatGeneral({ ...values, year })
    : calcVatSimple({ ...values, year }));
  const resultHtml = () => (general ? resultGeneral(calc(), range.label) : resultSimple(calc(), year));

  main.innerHTML = `
    <div class="selector period">
      <select id="year" aria-label="연도">${yearOptions(year)}</select>
      ${general ? `<div class="chips">${['h1', 'h2'].map((k) => `<button class="chip ${h === k ? 'on' : ''}" data-half="${k}">${k === 'h1' ? '1기 (1~6월)' : '2기 (7~12월)'}</button>`).join('')}</div>` : '<span class="badge">간이과세자 · 1년 단위</span>'}
    </div>
    <section class="card"><h2>${general ? '일반과세자' : '간이과세자'} 부가세 ${esc(range.label)}</h2>
      <div id="result">${resultHtml()}</div>
    </section>
    <section class="card"><h3>계산에 쓴 값 <small>고치면 바로 다시 계산 · 자동 저장</small></h3>
      <div class="form">${fields.map((f) => field(f, values, saved)).join('')}</div>
      ${book.salesTotal === 0 && book.vatPurchaseTotal === 0 ? '<p class="small muted">이 기간 장부가 비어 있습니다. 장부 탭에서 내역을 가져오거나 위 칸에 직접 넣으세요.</p>' : ''}
    </section>
    <section class="card small muted">
      <p>· 신고 기한: ${general ? '1기(1~6월) → 7월 25일, 2기(7~12월) → 다음 해 1월 25일' : '1년분 → 다음 해 1월 25일'}. 실제 신고는 <a href="https://hometax.go.kr" target="_blank" rel="noopener">홈택스</a>에서 합니다.</p>
      <p>· 매입세액은 세금계산서·카드영수증·현금영수증(지출증빙) 등 증빙이 있어야 공제됩니다. 접대비·승용차·면세품 매입은 공제되지 않습니다.</p>
      <p>· 이 계산은 추정입니다. 의제매입세액공제, 대손세액, 가산세 등은 반영하지 않습니다. (세율·기준 확인일 ${RULES.checked})</p>
    </section>`;

  main.querySelector('#year').addEventListener('change', (e) => { ctx.state.year = Number(e.target.value); ctx.refresh(); });
  main.querySelectorAll('[data-half]').forEach((b) => b.addEventListener('click', () => { ctx.state.period = b.dataset.half; ctx.refresh(); }));
  bindFields(main, { key, saved, values, ctx, recalc: () => { main.querySelector('#result').innerHTML = resultHtml(); } });
}
