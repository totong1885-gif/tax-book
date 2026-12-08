import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTable, parseDate, parseAmount, detectColumns, rowsToTransactions, decodeBytes } from '../js/csv.js';

test('날짜·금액 읽기', () => {
  assert.equal(parseDate('2026.01.05'), '2026-01-05');
  assert.equal(parseDate('2026-1-5 13:20:11'), '2026-01-05');
  assert.equal(parseDate('20260105'), '2026-01-05');
  assert.equal(parseDate('26/01/05'), '2026-01-05');
  assert.equal(parseDate('2026년 3월 2일'), '2026-03-02');
  assert.equal(parseDate('합계'), null);
  assert.equal(parseAmount('1,234,000'), 1234000);
  assert.equal(parseAmount('-5,000원'), -5000);
  assert.equal(parseAmount('(5,000)'), -5000);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('abc'), null);
});

test('CSV: 따옴표 안 쉼표, 탭 구분', () => {
  assert.deepEqual(parseTable('a,"b,c",d\n1,2,3'), [['a', 'b,c', 'd'], ['1', '2', '3']]);
  assert.deepEqual(parseTable('a\tb\n"1,000"\t2'), [['a', 'b'], ['1,000', '2']]);
});

test('EUC-KR 파일도 읽음', () => {
  // '거래' (EUC-KR: B0 C5 B7 A1)
  assert.equal(decodeBytes(new Uint8Array([0xB0, 0xC5, 0xB7, 0xA1])), '거래');
  assert.equal(decodeBytes(new TextEncoder().encode('﻿거래')), '거래');
});

const BANK = `국민은행 거래내역조회
계좌번호,123-45-6789
거래일시,적요,기재내용,출금액,입금액,잔액,거래점
2026.01.03 10:11:12,카드,신한카드,0,"1,100,000","5,000,000",
2026.01.04 09:00:00,자동이체,SK텔레콤,"55,000",0,"4,945,000",
2026.01.04 09:00:00,자동이체,SK텔레콤,"55,000",0,"4,890,000",
,,합계,"110,000","1,100,000",,`;

test('통장 내역: 제목 줄 찾기, 입금 +/출금 −, 같은 거래 두 번은 다른 id', () => {
  const rows = parseTable(BANK);
  const m = detectColumns(rows);
  assert.equal(m.kind, 'bank');
  assert.equal(m.headerRow, 2);
  assert.equal(rows[2][m.in], '입금액');
  assert.equal(rows[2][m.out], '출금액');
  const { txs, skipped } = rowsToTransactions(rows, m, { account: '국민' });
  assert.equal(txs.length, 3);
  assert.equal(skipped, 1);
  assert.equal(txs[0].amount, 1_100_000);
  assert.equal(txs[1].amount, -55_000);
  assert.match(txs[1].desc, /SK텔레콤/);
  assert.notEqual(txs[1].id, txs[2].id);
  // 같은 파일을 다시 읽으면 같은 id → 중복으로 안 들어감
  assert.deepEqual(rowsToTransactions(rows, m, { account: '국민' }).txs.map((t) => t.id), txs.map((t) => t.id));
});

test('카드 내역: 이용금액 = 지출(−), 취소(−금액)는 +', () => {
  const rows = parseTable('이용일자\t이용가맹점\t이용금액\t결제예정금액\n2026-02-01\tGS칼텍스 강남\t70,000\t70,000\n2026-02-02\t다이소\t-3,000\t-3,000');
  const m = detectColumns(rows);
  assert.equal(m.kind, 'card');
  assert.equal(rows[0][m.amount], '이용금액');
  const { txs } = rowsToTransactions(rows, m);
  assert.equal(txs[0].amount, -70_000);
  assert.equal(txs[0].source, 'card');
  assert.equal(txs[1].amount, 3_000);
});

test('못 찾으면 headerRow −1', () => {
  assert.equal(detectColumns(parseTable('가,나\n1,2')).headerRow, -1);
});
