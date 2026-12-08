// 세금 계산 (순수 함수, 화면·저장소와 무관). 모든 금액은 원 단위 정수.
// 기준은 RULES.checked 날짜에 확인한 값이다. 법이 바뀌면 이 파일의 숫자만 고치면 된다.

export const RULES = {
  checked: '2026-12-08',
  // 종합소득세 기본세율 (소득세법 제55조, 2023년 귀속부터 같음): [과세표준 상한, 세율, 누진공제]
  brackets: [
    [14_000_000, 0.06, 0],
    [50_000_000, 0.15, 1_260_000],
    [88_000_000, 0.24, 5_760_000],
    [150_000_000, 0.35, 15_440_000],
    [300_000_000, 0.38, 19_940_000],
    [500_000_000, 0.40, 25_940_000],
    [1_000_000_000, 0.42, 35_940_000],
    [Infinity, 0.45, 65_940_000],
  ],
  localRate: 0.1, // 지방소득세 = 결정세액의 10%
  basicPerPerson: 1_500_000, // 기본공제 1인당
  elderlyExtra: 1_000_000, // 경로우대(70세 이상) 추가공제
  disabledExtra: 2_000_000, // 장애인 추가공제
  standardCredit: 70_000, // 사업자 표준세액공제
  eFileCreditIncome: 20_000, // 종소세 전자신고세액공제
  eFileCreditVat: 10_000, // 부가세 전자신고세액공제(확정신고)
  bookkeepingCreditRate: 0.2, // 간편장부대상자가 복식부기로 신고 시 산출세액×기장소득비율×20%
  bookkeepingCreditLimit: 1_000_000,
  vatRate: 0.1,
  simplePurchaseRate: 0.005, // 간이과세자 매입세금계산서 등 수취세액공제 = 매입 공급대가 × 0.5%
  simpleExemptBelow: 48_000_000, // 간이과세자 납부의무 면제 (연 공급대가)
  simpleThreshold: 104_000_000, // 간이과세 적용 기준 (직전 연도 공급대가)
  // 간이과세자 업종별 부가가치율 (2021.7.1 이후)
  industries: {
    retail: { label: '소매업·음식점업·재생용 재료수집', rate: 0.15 },
    manufacturing: { label: '제조업·농임어업·소화물 전문운송', rate: 0.20 },
    lodging: { label: '숙박업', rate: 0.25 },
    service: { label: '건설·운수·창고·정보통신·그 밖의 서비스업', rate: 0.30 },
    professional: { label: '전문·과학·기술서비스, 사업지원·임대, 부동산 관련·임대업', rate: 0.40 },
  },
};

/** 신용카드 등 매출 세액공제(부가가치세법 제46조): 공급 연도별 공제율·연 한도.
 *  2027년 이후는 2026-12-08 현재 국회 심의 중이라 '현행 법 조문' 값(1%, 500만)을 쓰고 confirmed=false로 표시 */
export function cardCreditRule(year) {
  if (year <= 2026) return { rate: 0.013, limit: 10_000_000, confirmed: true };
  return { rate: 0.01, limit: 5_000_000, confirmed: false };
}

const won = (n) => Math.floor(Math.max(0, Number(n) || 0));

/** 과세표준 → 산출세액 */
export function progressiveTax(base) {
  const b = won(base);
  const [, rate, ded] = RULES.brackets.find(([cap]) => b <= cap);
  return Math.max(0, Math.floor(b * rate - ded));
}

/** 과세표준이 들어가는 구간의 세율 */
export function marginalRate(base) {
  const b = won(base);
  return RULES.brackets.find(([cap]) => b <= cap)[1];
}

/** 노란우산공제 소득공제 한도 (사업소득금액 기준, 2025년 납입분부터) */
export function umbrellaLimit(bizIncome) {
  if (bizIncome <= 40_000_000) return 6_000_000;
  if (bizIncome <= 100_000_000) return 4_000_000;
  return 2_000_000;
}

/**
 * 종합소득세 (사업소득만 있는 개인사업자 기준 추정)
 * @param {object} i
 *  revenue 총수입금액, expenses 필요경비,
 *  spouse(0|1) dependents(본인·배우자 외 부양가족 수) elderly(70세 이상 수) disabled(장애인 수),
 *  pension 국민연금 납부액, umbrella 노란우산 납입액, otherDeduction 기타 소득공제,
 *  otherCredit 기타 세액공제, eFile 전자신고 여부, doubleEntry 간편장부대상자가 복식부기로 신고,
 *  prepaid 중간예납·원천징수 등 이미 낸 세금
 */
export function calcIncomeTax(i) {
  const revenue = won(i.revenue);
  const expenses = won(i.expenses);
  const income = Math.max(0, revenue - expenses); // 사업소득금액 (결손이면 0으로 봄)
  const loss = Math.max(0, expenses - revenue);
  const persons = 1 + (i.spouse ? 1 : 0) + won(i.dependents);
  const personal = persons * RULES.basicPerPerson + won(i.elderly) * RULES.elderlyExtra + won(i.disabled) * RULES.disabledExtra;
  const pension = won(i.pension);
  const umbrellaCap = umbrellaLimit(income);
  const umbrella = Math.min(won(i.umbrella), umbrellaCap);
  const deductions = personal + pension + umbrella + won(i.otherDeduction);
  const base = Math.max(0, income - deductions);
  const computed = progressiveTax(base);

  const credits = [];
  credits.push({ label: '표준세액공제', amount: RULES.standardCredit });
  if (i.doubleEntry) {
    credits.push({ label: '기장세액공제(복식부기)', amount: Math.min(Math.floor(computed * RULES.bookkeepingCreditRate), RULES.bookkeepingCreditLimit) });
  }
  if (i.eFile) credits.push({ label: '전자신고세액공제', amount: RULES.eFileCreditIncome });
  if (won(i.otherCredit)) credits.push({ label: '기타 세액공제', amount: won(i.otherCredit) });
  const creditTotal = Math.min(computed, credits.reduce((s, c) => s + c.amount, 0)); // 산출세액보다 많이 빼지 못함
  const decided = computed - creditTotal;
  const local = Math.floor(decided * RULES.localRate);
  const prepaid = won(i.prepaid);
  const payable = decided - prepaid; // 음수면 환급
  return {
    revenue, expenses, income, loss, persons, personal, pension, umbrella, umbrellaCap,
    umbrellaCut: won(i.umbrella) - umbrella,
    deductions, base, rate: marginalRate(base), computed, credits, creditTotal, decided, local, prepaid,
    payable, total: payable + local,
  };
}

/** 부가세 포함 금액 → 공급가액·세액 (10원 미만은 공급가액 쪽에 남김) */
export function splitVat(total) {
  const t = Math.round(Number(total) || 0);
  const vat = Math.round(t / 11);
  return { supply: t - vat, vat };
}

/**
 * 일반과세자 부가세 (한 과세기간)
 * salesTotal 매출 합계(부가세 포함), cardSales 그중 카드·현금영수증 매출(부가세 포함),
 * purchaseTotal 공제받을 매입 합계(부가세 포함, 세금계산서·카드 등 증빙 있는 것),
 * year 공급 연도, cardCreditUsed 같은 해 앞 기간에 이미 받은 카드공제, eFile, prepaid 예정고지로 이미 낸 세액
 */
export function calcVatGeneral(i) {
  const sales = splitVat(won(i.salesTotal));
  const purchase = splitVat(won(i.purchaseTotal));
  const before = sales.vat - purchase.vat; // 음수면 환급세액
  const rule = cardCreditRule(i.year);
  const credits = [];
  if (before > 0) {
    const cardRoom = Math.max(0, rule.limit - won(i.cardCreditUsed));
    const card = Math.min(Math.floor(won(i.cardSales) * rule.rate), cardRoom, before);
    if (card > 0) credits.push({ label: `신용카드 등 매출세액공제 (${(rule.rate * 100).toFixed(1)}%)`, amount: card, unconfirmed: !rule.confirmed });
    if (i.eFile && before - card > 0) credits.push({ label: '전자신고세액공제', amount: Math.min(RULES.eFileCreditVat, before - card) });
  }
  const creditTotal = credits.reduce((s, c) => s + c.amount, 0);
  const decided = before - creditTotal;
  const prepaid = won(i.prepaid);
  return { sales, purchase, before, credits, creditTotal, decided, prepaid, payable: decided - prepaid, cardRule: rule };
}

/**
 * 간이과세자 부가세 (1년)
 * salesTotal 공급대가(부가세 포함 매출), industry 업종 키, purchaseTotal 세금계산서·카드 등 수취한 매입 공급대가,
 * cardSales 카드·현금영수증 매출, year, eFile, prepaid 예정부과로 낸 세액
 */
export function calcVatSimple(i) {
  const ind = RULES.industries[i.industry] || RULES.industries.service;
  const salesTotal = won(i.salesTotal);
  const computed = Math.floor(salesTotal * ind.rate * RULES.vatRate);
  const rule = cardCreditRule(i.year);
  const purchaseCredit = Math.floor(won(i.purchaseTotal) * RULES.simplePurchaseRate);
  const card = Math.min(Math.floor(won(i.cardSales) * rule.rate), rule.limit);
  const credits = [
    { label: '매입세금계산서 등 수취세액공제 (0.5%)', amount: purchaseCredit },
    { label: `신용카드 등 매출세액공제 (${(rule.rate * 100).toFixed(1)}%)`, amount: card, unconfirmed: !rule.confirmed },
  ];
  if (i.eFile) credits.push({ label: '전자신고세액공제', amount: RULES.eFileCreditVat });
  const creditSum = credits.reduce((s, c) => s + c.amount, 0);
  const creditTotal = Math.min(computed, creditSum); // 간이과세자는 공제가 세액보다 커도 환급 없음
  const exempt = salesTotal < RULES.simpleExemptBelow;
  const decided = exempt ? 0 : computed - creditTotal;
  const prepaid = won(i.prepaid);
  return {
    industry: ind, salesTotal, computed, credits, creditTotal, creditCut: creditSum - creditTotal, exempt, decided, prepaid,
    payable: decided - prepaid, overThreshold: salesTotal >= RULES.simpleThreshold, cardRule: rule,
  };
}

// ---------- 원천세 ----------
// 근로소득(상용)은 간이세액표가 커서 계산하지 않고 세액을 직접 받는다.
export const WITHHOLD_TYPES = {
  wage: { label: '근로소득 (직원 급여)', note: '간이세액표 세액 직접 입력' },
  daily: { label: '일용근로 (알바 일당)', note: '(일당−15만)×6%×45%, 하루 1천 원 미만 면제' },
  biz: { label: '사업소득 (프리랜서 3.3%)', note: '소득세 3% + 지방 0.3%' },
  other: { label: '기타소득 (강연료 등 8.8%)', note: '필요경비 60%, 12만 5천 원 이하 면제' },
};
const cut10 = (n) => Math.floor(Math.max(0, n) / 10) * 10; // 원천징수세액 10원 미만 버림

/**
 * 한 사람 원천세. p: { type, amount(지급액), days(일용 일수), dayPay(일용 일당), tax(근로 직접 입력 소득세) }
 * @returns {{paid, incomeTax, localTax, total}}
 */
export function calcWithholding(p) {
  let paid = won(p.amount);
  let incomeTax = 0;
  if (p.type === 'wage') incomeTax = cut10(won(p.tax));
  else if (p.type === 'daily') {
    const days = Math.max(1, won(p.days));
    const perDay = Math.floor(Math.max(0, won(p.dayPay) - 150_000) * 0.06 * 0.45);
    incomeTax = perDay < 1_000 ? 0 : cut10(perDay) * days;
    paid = won(p.dayPay) * days;
  } else if (p.type === 'biz') incomeTax = cut10(paid * 0.03);
  else if (p.type === 'other') incomeTax = paid * 0.4 <= 50_000 ? 0 : cut10(paid * 0.4 * 0.2);
  const localTax = cut10(incomeTax * RULES.localRate);
  return { paid, incomeTax, localTax, total: incomeTax + localTax };
}
