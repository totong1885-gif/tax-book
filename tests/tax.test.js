import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressiveTax, calcIncomeTax, calcVatGeneral, calcVatSimple, splitVat, umbrellaLimit, cardCreditRule } from '../js/tax.js';

test('누진세율: 구간 경계와 누진공제', () => {
  assert.equal(progressiveTax(0), 0);
  assert.equal(progressiveTax(14_000_000), 840_000);
  assert.equal(progressiveTax(50_000_000), 6_240_000); // 5천만×15%−126만
  assert.equal(progressiveTax(60_000_000), 8_640_000); // 국세청 예시: 6천만×24%−576만
  assert.equal(progressiveTax(150_000_000), 37_060_000);
  assert.equal(progressiveTax(1_500_000_000), 609_060_000);
  // 구간 경계에서 세액이 이어진다 (누진공제가 맞는지)
  for (const b of [14e6, 50e6, 88e6, 150e6, 300e6, 500e6, 1e9]) {
    assert.ok(progressiveTax(b + 1) - progressiveTax(b) <= 1, `경계 ${b}`);
  }
});

test('종소세: 수입−경비−공제 → 세액, 지방소득세 10%', () => {
  const r = calcIncomeTax({ revenue: 80_000_000, expenses: 30_000_000, spouse: true, dependents: 1, pension: 2_000_000, eFile: true });
  assert.equal(r.income, 50_000_000);
  assert.equal(r.personal, 4_500_000);
  assert.equal(r.base, 50_000_000 - 4_500_000 - 2_000_000);
  assert.equal(r.computed, progressiveTax(43_500_000));
  assert.equal(r.creditTotal, 90_000); // 표준 7만 + 전자신고 2만
  assert.equal(r.local, Math.floor(r.decided * 0.1));
  assert.equal(r.total, r.decided + r.local);
});

test('종소세: 결손이면 0, 세액공제는 산출세액까지만', () => {
  const r = calcIncomeTax({ revenue: 10_000_000, expenses: 12_000_000 });
  assert.equal(r.income, 0);
  assert.equal(r.loss, 2_000_000);
  assert.equal(r.decided, 0);
  assert.equal(r.total, 0);
});

test('노란우산 한도', () => {
  assert.equal(umbrellaLimit(40_000_000), 6_000_000);
  assert.equal(umbrellaLimit(40_000_001), 4_000_000);
  assert.equal(umbrellaLimit(200_000_000), 2_000_000);
  const r = calcIncomeTax({ revenue: 60_000_000, expenses: 20_000_000, umbrella: 9_000_000 });
  assert.equal(r.umbrella, 6_000_000);
  assert.equal(r.umbrellaCut, 3_000_000);
});

test('부가세 포함 금액 나누기', () => {
  assert.deepEqual(splitVat(11_000), { supply: 10_000, vat: 1_000 });
  assert.deepEqual(splitVat(0), { supply: 0, vat: 0 });
});

test('일반과세자 부가세: 매출세액−매입세액−카드공제', () => {
  const r = calcVatGeneral({ year: 2026, salesTotal: 55_000_000, purchaseTotal: 22_000_000, cardSales: 33_000_000, eFile: true });
  assert.equal(r.sales.vat, 5_000_000);
  assert.equal(r.purchase.vat, 2_000_000);
  assert.equal(r.credits[0].amount, 429_000); // 3,300만×1.3%
  assert.equal(r.decided, 3_000_000 - 429_000 - 10_000);
  // 매입이 더 많으면 환급, 카드공제 없음
  const refund = calcVatGeneral({ year: 2026, salesTotal: 11_000_000, purchaseTotal: 22_000_000, cardSales: 11_000_000 });
  assert.equal(refund.payable, -1_000_000);
  assert.equal(refund.creditTotal, 0);
  // 연 한도: 앞 기에 쓴 만큼 줄어든다
  const capped = calcVatGeneral({ year: 2026, salesTotal: 2_200_000_000, cardSales: 2_200_000_000, cardCreditUsed: 9_500_000 });
  assert.equal(capped.credits[0].amount, 500_000);
});

test('카드매출 세액공제: 2027년 이후는 확정 전 표시', () => {
  assert.equal(cardCreditRule(2026).confirmed, true);
  assert.equal(cardCreditRule(2027).confirmed, false);
});

test('간이과세자: 업종 부가가치율, 4,800만 미만 납부면제, 환급 없음', () => {
  const r = calcVatSimple({ year: 2026, salesTotal: 80_000_000, industry: 'retail', purchaseTotal: 30_000_000, cardSales: 50_000_000 });
  assert.equal(r.computed, 1_200_000); // 8천만×15%×10%
  assert.equal(r.credits[0].amount, 150_000); // 3천만×0.5%
  assert.equal(r.credits[1].amount, 650_000); // 5천만×1.3%
  assert.equal(r.decided, 400_000);
  const ex = calcVatSimple({ year: 2026, salesTotal: 47_999_999, industry: 'service' });
  assert.equal(ex.exempt, true);
  assert.equal(ex.decided, 0);
  const big = calcVatSimple({ year: 2026, salesTotal: 50_000_000, industry: 'retail', cardSales: 50_000_000, purchaseTotal: 50_000_000 });
  assert.equal(big.decided, 0);
  assert.ok(big.creditCut > 0);
});

test('원천세: 3.3%, 8.8%, 일용 2.7%, 소액·과세최저한', async () => {
  const { calcWithholding } = await import('../js/tax.js');
  assert.deepEqual(calcWithholding({ type: 'biz', amount: 1_000_000 }), { paid: 1_000_000, incomeTax: 30_000, localTax: 3_000, total: 33_000 });
  assert.equal(calcWithholding({ type: 'other', amount: 1_000_000 }).total, 88_000);
  assert.equal(calcWithholding({ type: 'other', amount: 125_000 }).total, 0);
  const d = calcWithholding({ type: 'daily', dayPay: 200_000, days: 5 }); // 일 1,350원 → ×5
  assert.equal(d.paid, 1_000_000);
  assert.equal(d.incomeTax, 6_750);
  assert.equal(d.localTax, 670); // 10원 미만 버림
  assert.equal(calcWithholding({ type: 'daily', dayPay: 180_000, days: 3 }).incomeTax, 0); // 일 810원 → 면제
  assert.equal(calcWithholding({ type: 'wage', amount: 3_000_000, tax: 74_356 }).incomeTax, 74_350);
});
