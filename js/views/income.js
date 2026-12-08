// 종합소득세 탭: 1년 장부 → 사업소득 → 공제 → 세액. 절세 팁(노란우산) 비교
import { esc, won } from '../util.js';
import { calcIncomeTax, umbrellaLimit, RULES } from '../tax.js';
import { periodRange, bookFigures } from '../ledger.js';
import { yearOptions, field, bindFields, line } from './common.js';

function resultHtml(r, values) {
  const pay = r.total;
  // 노란우산을 한도까지 넣으면 얼마나 줄어드나
  const room = r.umbrellaCap - r.umbrella;
  let tip = '';
  if (r.base > 0 && room > 0) {
    const alt = calcIncomeTax({ ...values, umbrella: r.umbrellaCap });
    const save = r.total - alt.total;
    if (save > 0) tip = `<p class="tip">💡 노란우산공제를 ${won(room)} 더 넣으면 세금이 약 <b>${won(save)}</b> 줄어듭니다 (한도 ${won(r.umbrellaCap)}).</p>`;
  }
  return `<div class="result ${pay > 0 ? '' : 'refund'}"><span>${pay >= 0 ? '낼 세금(추정, 지방소득세 포함)' : '돌려받을 세금(추정)'}</span><b>${won(Math.abs(pay))}</b></div>
    <div class="rows">
      ${line('총수입금액', won(r.revenue))}
      ${line('− 필요경비', won(r.expenses))}
      ${line('= 사업소득금액', won(r.income), 'sub')}
      ${r.loss ? line('<small class="warn-text">결손금 (다음 해로 넘어갈 수 있음)</small>', won(r.loss)) : ''}
      ${line(`− 인적공제 (${r.persons}명${r.personal > r.persons * RULES.basicPerPerson ? ' + 추가공제' : ''})`, won(r.personal))}
      ${r.pension ? line('− 국민연금 보험료', won(r.pension)) : ''}
      ${r.umbrella ? line('− 노란우산공제', won(r.umbrella)) : ''}
      ${r.umbrellaCut ? line('<small>노란우산 한도 초과분 (공제 안 됨)</small>', won(r.umbrellaCut)) : ''}
      ${values.otherDeduction ? line('− 기타 소득공제', won(values.otherDeduction)) : ''}
      ${line(`= 과세표준 <small>(세율 ${Math.round(r.rate * 100)}% 구간)</small>`, won(r.base), 'sub')}
      ${line('산출세액', won(r.computed))}
      ${r.credits.map((c) => line(`− ${esc(c.label)}`, won(c.amount))).join('')}
      ${r.creditTotal < r.credits.reduce((s, c) => s + c.amount, 0) ? line('<small>세액공제는 산출세액까지만</small>', '') : ''}
      ${line('= 결정세액 (종합소득세)', won(r.decided), 'sub')}
      ${r.prepaid ? line('− 중간예납·기납부세액', won(r.prepaid)) : ''}
      ${line('종합소득세 납부(환급)', won(r.payable))}
      ${line('+ 지방소득세 (결정세액의 10%)', won(r.local))}
      ${line('합계', won(pay), 'total')}
    </div>${tip}`;
}

export async function render(main, ctx) {
  const settings = await ctx.settings();
  const txs = await ctx.db.allTx();
  const year = ctx.state.year;
  const book = bookFigures(txs, periodRange(year, 'year'), settings.taxType);
  const key = `income-${year}`;
  const saved = await ctx.db.kvGet(key, {});
  const defaults = {
    revenue: book.revenue, expenses: book.expenses, pension: book.pension,
    spouse: false, dependents: 0, elderly: 0, disabled: 0, umbrella: 0, otherDeduction: 0, otherCredit: 0, prepaid: 0,
    eFile: true, doubleEntry: false,
  };
  const values = { ...defaults, ...saved };

  const fields = [
    { id: 'revenue', label: '총수입금액', book: book.revenue, hint: settings.taxType === 'general' ? '매출에서 부가세를 뺀 금액' : '' },
    { id: 'expenses', label: '필요경비', book: book.expenses, hint: settings.taxType === 'general' ? '공제받은 부가세는 비용에서 뺌' : '' },
    { id: 'pension', label: '국민연금 낸 돈 (본인)', book: book.pension },
    { id: 'spouse', type: 'check', label: '배우자 공제', hint: '배우자 연 소득금액 100만 원 이하' },
    { id: 'dependents', type: 'count', label: '부양가족 수 (본인·배우자 제외)', hint: '만 20세 이하 자녀, 만 60세 이상 부모 등 · 소득 요건 있음' },
    { id: 'elderly', type: 'count', label: '그중 만 70세 이상', hint: '1명당 100만 원 추가' },
    { id: 'disabled', type: 'count', label: '장애인 (본인 포함)', hint: '1명당 200만 원 추가' },
    { id: 'umbrella', label: '노란우산공제 낸 돈', hint: `올해 한도 ${won(umbrellaLimit(Math.max(0, values.revenue - values.expenses)))}` },
    { id: 'otherDeduction', label: '기타 소득공제', hint: '연금저축 등은 세액공제라 아래 칸에' },
    { id: 'otherCredit', label: '기타 세액공제', hint: '연금저축·자녀·창업감면 등 직접 계산한 금액' },
    { id: 'prepaid', label: '중간예납 등 이미 낸 세금', hint: '11월에 낸 중간예납' },
    { id: 'doubleEntry', type: 'check', label: '복식부기로 신고 (간편장부 대상자)', hint: '기장세액공제 20%, 한도 100만 원' },
    { id: 'eFile', type: 'check', label: '홈택스로 직접 전자신고', hint: '2만 원 공제' },
  ];

  main.innerHTML = `
    <div class="selector period"><select id="year" aria-label="귀속 연도">${yearOptions(year)}</select>
      <span class="badge">${year + 1}년 5월 신고분</span></div>
    <section class="card"><h2>${year}년 종합소득세 (사업소득)</h2><div id="result"></div></section>
    <section class="card"><h3>계산에 쓴 값 <small>고치면 바로 다시 계산 · 자동 저장</small></h3>
      <div class="form">${fields.map((f) => field(f, values, saved)).join('')}</div></section>
    <section class="card small muted">
      <p>· 장부(간편장부·복식부기)로 신고하는 경우의 추정입니다. 장부 없이 경비율(단순·기준경비율)로 신고하면 결과가 다릅니다.</p>
      <p>· 사업소득만 있다고 가정합니다. 근로·이자·연금 소득이 따로 있으면 합산해야 합니다.</p>
      <p>· 성실신고확인 대상, 감면, 가산세, 결손금 이월공제는 반영하지 않습니다. 세율은 소득세법 제55조 기준 (확인일 ${RULES.checked}).</p>
      <p>· 신고: <a href="https://hometax.go.kr" target="_blank" rel="noopener">홈택스</a> → 종합소득세 신고 (5월 1~31일).</p>
    </section>`;

  const recalc = () => { main.querySelector('#result').innerHTML = resultHtml(calcIncomeTax(values), values); };
  recalc();
  main.querySelector('#year').addEventListener('change', (e) => { ctx.state.year = Number(e.target.value); ctx.refresh(); });
  bindFields(main, { key, saved, values, ctx, recalc });
}
