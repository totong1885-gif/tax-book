import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, addRule, reclassify, summarize, bookFigures, periodRange, learnKeyword } from '../js/ledger.js';

const tx = (desc, amount, extra = {}) => ({ id: desc + amount, date: '2026-03-10', desc, amount, ...extra });

test('기본 규칙: 방향에 따라 다르게', () => {
  assert.equal(classify(tx('신한카드 가맹점대금', 500_000)).cat, 'sales');
  assert.equal(classify(tx('신한카드 결제대금', -500_000)).cat, 'transfer'); // 카드값은 이중계산 방지로 제외
  assert.equal(classify(tx('GS칼텍스 역삼점', -60_000)).cat, 'car');
  assert.equal(classify(tx('KTX 서울-부산', -59_800)).cat, 'travel');
  assert.equal(classify(tx('SK텔레콤 자동이체', -55_000)).cat, 'telecom');
  assert.equal(classify(tx('예금이자', 1_234)).cat, 'nonBiz');
  assert.equal(classify(tx('부가세 납부', -300_000)).cat, 'transfer');
  assert.equal(classify(tx('김철수', -100_000)).cat, 'none');
});

test('사용자 규칙이 기본 규칙보다 먼저, 긴 키워드부터', () => {
  let rules = addRule([], '(주)행복식자재 12345', -200_000, 'goods');
  assert.equal(rules[0].kw, '행복식자재');
  assert.equal(classify(tx('행복식자재 2026-03', -10_000), rules).cat, 'goods');
  assert.equal(classify(tx('행복식자재', 10_000), rules).cat, 'none'); // 들어온 돈에는 안 맞음
  rules = addRule(rules, 'GS칼텍스', -1, 'goods');
  assert.equal(classify(tx('GS칼텍스 역삼', -60_000), rules).by, 'mine');
  assert.equal(learnKeyword('스타벅스 1234-5678'), '스타벅스');
});

test('다시 분류: 직접 고른 거래는 건드리지 않음', () => {
  const rules = [{ kw: '김철수', cat: 'wage', dir: 'out' }];
  const list = [tx('김철수', -100, { cat: 'none', catBy: 'auto' }), tx('김철수 ', -200, { cat: 'private', catBy: 'user' })];
  const changed = reclassify(list, rules);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].cat, 'wage');
});

test('합계: 취소는 빠지고, 미분류·국민연금 따로', () => {
  const list = [
    tx('매출', 1_100_000, { cat: 'sales' }),
    tx('주유', -110_000, { cat: 'car' }),
    tx('주유 취소', 10_000, { cat: 'car' }),
    tx('다이소', -11_000, { cat: 'supplies' }),
    tx('국민연금', -300_000, { cat: 'pension' }),
    tx('모름', -5_000, { cat: 'none' }),
    tx('카드대금', -900_000, { cat: 'transfer' }),
  ];
  const s = summarize(list);
  assert.equal(s.income, 1_100_000);
  assert.equal(s.expense, 111_000);
  assert.equal(s.pension, 300_000);
  assert.equal(s.noneCount, 1);
  assert.equal(s.vatPurchase, 11_000); // 차량유지비는 기본 불공제, 소모품비만
});

test('종소세용 숫자: 일반과세자는 부가세를 뺀다', () => {
  const list = [
    tx('매출', 1_100_000, { cat: 'sales' }),
    tx('다이소', -11_000, { cat: 'supplies' }),
    tx('주유', -110_000, { cat: 'car' }),
    tx('주유2', -55_000, { cat: 'car', vat: true }), // 화물차 → 공제로 바꿈
  ];
  const g = bookFigures(list, null, 'general');
  assert.equal(g.salesTotal, 1_100_000);
  assert.equal(g.revenue, 1_000_000);
  assert.equal(g.vatPurchaseTotal, 66_000);
  assert.equal(g.expenses, 10_000 + 110_000 + 50_000);
  const s = bookFigures(list, null, 'simple');
  assert.equal(s.revenue, 1_100_000);
  assert.equal(s.expenses, 176_000);
});

test('기간', () => {
  assert.deepEqual(periodRange(2026, 'h2'), { from: '2026-07-01', to: '2026-12-31', label: '2026년 2기 (7~12월)' });
  assert.equal(periodRange(2028, 'm2').to, '2028-02-29');
});
