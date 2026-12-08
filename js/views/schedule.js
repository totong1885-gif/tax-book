// 일정 탭: 신고·납부 마감 D-day, 휴대폰 캘린더로 보내기(알림 포함)
import { esc, download } from '../util.js';
import { deadlines, dDay, toIcs } from '../schedule.js';
import { yearOptions } from './common.js';

const KIND = { vat: '부가세', income: '종소세', payroll: '원천세' };
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

export async function render(main, ctx) {
  const settings = await ctx.settings();
  const year = ctx.state.year;
  const list = deadlines(year, settings);
  const today = new Date();

  main.innerHTML = `
    <div class="selector period"><select id="year" aria-label="연도">${yearOptions(year)}</select></div>
    <section class="card">
      <h2>${year}년 신고·납부 일정</h2>
      <p class="small muted">${{ general: '일반과세자', simple: '간이과세자', exempt: '면세사업자' }[settings.taxType]}${settings.hasEmployees ? ' · 직원 있음' : ''} 기준 (설정 탭에서 바꿀 수 있음)</p>
      <div class="rows">${list.map((e) => {
        const d = dDay(e.date, today);
        const dt = new Date(`${e.date}T00:00:00`);
        return `<div class="row due ${d < 0 ? 'past' : d <= 7 ? 'soon' : ''}">
          <span class="time">${dt.getMonth() + 1}/${dt.getDate()}<small>(${DOW[dt.getDay()]})</small></span>
          <span class="who">${esc(e.title)}<small>${esc(e.detail)}</small></span>
          <span class="tag">${KIND[e.kind]}</span>
          <b>${d < 0 ? '지남' : d === 0 ? '오늘' : `D-${d}`}</b></div>`;
      }).join('')}</div>
      <div class="actions"><button class="btn primary big" id="ics">📅 휴대폰 캘린더에 넣기</button></div>
      <p class="small muted">받은 .ics 파일을 열면 구글·삼성·아이폰 캘린더에 일정이 들어가고, <b>마감 3일 전과 하루 전 오전 9시</b>에 알림이 옵니다. (서버가 없어 앱이 직접 알림을 보내지는 않습니다)</p>
    </section>
    <section class="card small muted">
      <p>· 마감일이 토·일·고정 공휴일이면 다음 평일로 미뤘습니다. 설날·추석·대체공휴일은 반영하지 않으니 국세청 공지를 확인하세요.</p>
      <p>· 예정고지·중간예납은 세무서에서 고지서가 온 경우에만 냅니다.</p>
    </section>`;

  main.querySelector('#year').addEventListener('change', (e) => { ctx.state.year = Number(e.target.value); ctx.refresh(); });
  main.querySelector('#ics').addEventListener('click', () => {
    const future = list.filter((e) => dDay(e.date, today) >= 0);
    if (!future.length) { ctx.toast('남은 일정이 없습니다. 연도를 바꿔 보세요', 'error'); return; }
    download(`세금일정_${year}.ics`, toIcs(future), 'text/calendar;charset=utf-8');
    ctx.toast(`${future.length}개 일정 파일을 받았습니다. 열어서 캘린더에 추가하세요`);
  });
}
