// 개인사업자 신고·납부 일정. 마감일이 토·일·고정 공휴일이면 다음 평일로 미룬다.
// 설날·추석·대체공휴일 등 해마다 바뀌는 휴일은 반영하지 않으므로 화면에 안내한다.

const FIXED_HOLIDAYS = ['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25'];

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 기한이 휴일이면 다음 날 (국세기본법 제5조) */
export function shiftToBusinessDay(y, m, d) {
  const date = new Date(y, m - 1, d);
  for (;;) {
    const dow = date.getDay();
    const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    if (dow !== 0 && dow !== 6 && !FIXED_HOLIDAYS.includes(md)) return ymd(date);
    date.setDate(date.getDate() + 1);
  }
}

/**
 * 한 해의 일정
 * @param {number} year
 * @param {{taxType:'general'|'simple'|'exempt', hasEmployees:boolean}} s
 */
export function deadlines(year, s = {}) {
  const y = Number(year);
  const t = s.taxType || 'general';
  const list = [];
  const add = (m, d, title, detail, kind) => list.push({ id: `${y}-${pad(m)}-${pad(d)}-${kind}`, date: shiftToBusinessDay(y, m, d), title, detail, kind });

  if (t === 'general') {
    add(1, 25, '부가세 2기 확정신고·납부', `${y - 1}년 7~12월분. 홈택스 신고`, 'vat');
    add(4, 25, '부가세 1기 예정고지 납부', '고지서를 받은 경우만 (직전 기 납부세액의 절반)', 'vat');
    add(7, 25, '부가세 1기 확정신고·납부', `${y}년 1~6월분`, 'vat');
    add(10, 25, '부가세 2기 예정고지 납부', '고지서를 받은 경우만', 'vat');
  } else if (t === 'simple') {
    add(1, 25, '간이과세자 부가세 신고·납부', `${y - 1}년 1~12월분. 매출 4,800만 원 미만이면 납부 면제(신고는 해야 함)`, 'vat');
    add(7, 25, '간이과세자 예정부과 납부', '고지서를 받은 경우만', 'vat');
  } else {
    add(2, 10, '면세사업자 사업장현황신고', `${y - 1}년 수입금액 신고`, 'vat');
  }
  add(5, 31, '종합소득세·지방소득세 신고·납부', `${y - 1}년 소득. 성실신고확인 대상자는 6월 30일까지`, 'income');
  add(11, 30, '종합소득세 중간예납 납부', '고지서를 받은 경우 (작년 세액의 절반)', 'income');
  if (s.hasEmployees) {
    for (let m = 1; m <= 12; m++) add(m, 10, '원천세 신고·납부', `${m === 1 ? 12 : m - 1}월에 준 급여분 (반기납부 승인 시 1·7월만)`, 'payroll');
    add(3, 10, '근로소득 지급명세서 제출', `${y - 1}년 급여분 (연말정산)`, 'payroll');
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

/** 오늘 기준 D-day (오늘이 마감이면 0) */
export function dDay(dateStr, today = new Date()) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / 86_400_000);
}

/** 오늘 이후 가까운 일정 (올해 + 내년) */
export function upcoming(s, today = new Date(), count = 5) {
  const y = today.getFullYear();
  return [...deadlines(y, s), ...deadlines(y + 1, s)]
    .map((e) => ({ ...e, dday: dDay(e.date, today) }))
    .filter((e) => e.dday >= 0)
    .slice(0, count);
}

const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

/** 휴대폰·구글 캘린더에 넣을 .ics. 3일 전·하루 전 오전 9시 알림 */
export function toIcs(events, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//taxbook//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    const start = e.date.replace(/-/g, '');
    const endD = new Date(`${e.date}T00:00:00`);
    endD.setDate(endD.getDate() + 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@taxbook`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${ymd(endD).replace(/-/g, '')}`,
      `SUMMARY:${icsText(`[세금] ${e.title}`)}`,
      `DESCRIPTION:${icsText(e.detail || '')}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.title)}`, 'TRIGGER:-P2DT15H', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(e.title)}`, 'TRIGGER:-PT15H', 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
