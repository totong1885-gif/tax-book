import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deadlines, shiftToBusinessDay, dDay, upcoming, toIcs } from '../js/schedule.js';

test('주말이면 다음 평일', () => {
  assert.equal(shiftToBusinessDay(2026, 1, 25), '2026-01-26'); // 2026-01-25 일요일
  assert.equal(shiftToBusinessDay(2026, 5, 31), '2026-06-01'); // 일요일
  assert.equal(shiftToBusinessDay(2026, 7, 27), '2026-07-27');
  assert.equal(shiftToBusinessDay(2027, 10, 9), '2027-10-11'); // 한글날 토요일 → 월
});

test('과세유형별 일정', () => {
  const g = deadlines(2027, { taxType: 'general' });
  assert.equal(g.filter((e) => e.kind === 'vat').length, 4);
  assert.ok(g.some((e) => e.title.startsWith('종합소득세·지방소득세')));
  const s = deadlines(2027, { taxType: 'simple' });
  assert.equal(s.filter((e) => e.kind === 'vat').length, 2);
  const x = deadlines(2027, { taxType: 'exempt', hasEmployees: true });
  assert.ok(x.some((e) => e.title.includes('사업장현황신고')));
  assert.equal(x.filter((e) => e.title === '원천세 신고·납부').length, 12);
  assert.deepEqual(g.map((e) => e.date), [...g.map((e) => e.date)].sort());
});

test('D-day, 다가오는 일정', () => {
  assert.equal(dDay('2026-12-10', new Date(2026, 11, 8, 23, 0)), 2);
  const up = upcoming({ taxType: 'general' }, new Date(2026, 11, 8), 2);
  assert.equal(up[0].title, '부가세 2기 확정신고·납부');
  assert.equal(up[0].date, '2027-01-25');
});

test('ics: 알림 두 개, 줄바꿈 CRLF', () => {
  const ics = toIcs(deadlines(2027, { taxType: 'simple' }).slice(0, 1), new Date('2026-12-08T00:00:00Z'));
  assert.match(ics, /DTSTART;VALUE=DATE:20270125/);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 2);
  assert.ok(ics.includes('\r\n'));
});

test('서비스워커 캐시 목록에 모든 앱 파일이 있다', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const js = readdirSync(new URL('../js', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `./js/${f}`);
  const views = readdirSync(new URL('../js/views', import.meta.url)).map((f) => `./js/views/${f}`);
  for (const f of [...js, ...views]) assert.ok(sw.includes(`'${f}'`), `${f} 빠짐`);
});
