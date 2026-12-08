// 장부: 계정과목, 자동 분류 규칙, 기간별 합계. 순수 함수.

/** kind: income 수입 / expense 비용 / pension 국민연금(소득공제) / exclude 장부에서 뺌 / none 미분류
 *  vat: 일반과세자 매입세액 공제 기본값(증빙이 있다는 전제). 거래마다 바꿀 수 있다 */
export const CATEGORIES = [
  { id: 'none', label: '미분류', kind: 'none', vat: false },
  { id: 'sales', label: '매출', kind: 'income', vat: false },
  { id: 'otherIncome', label: '기타 수입', kind: 'income', vat: false },
  { id: 'goods', label: '상품·원재료 매입', kind: 'expense', vat: true },
  { id: 'rent', label: '임차료·관리비', kind: 'expense', vat: true },
  { id: 'wage', label: '인건비', kind: 'expense', vat: false },
  { id: 'telecom', label: '통신비', kind: 'expense', vat: true },
  { id: 'car', label: '차량유지비', kind: 'expense', vat: false, note: '승용차는 대부분 매입세액 불공제(경차·9인승 이상·화물차는 공제)' },
  { id: 'travel', label: '여비교통비', kind: 'expense', vat: false },
  { id: 'meal', label: '복리후생비(식대 등)', kind: 'expense', vat: true },
  { id: 'entertain', label: '기업업무추진비(접대비)', kind: 'expense', vat: false, note: '부가세 매입세액 불공제' },
  { id: 'supplies', label: '소모품비', kind: 'expense', vat: true },
  { id: 'ads', label: '광고선전비', kind: 'expense', vat: true },
  { id: 'fee', label: '지급수수료', kind: 'expense', vat: true },
  { id: 'insurance', label: '보험료', kind: 'expense', vat: false },
  { id: 'interest', label: '이자비용', kind: 'expense', vat: false },
  { id: 'taxes', label: '세금과공과(건강보험 등)', kind: 'expense', vat: false },
  { id: 'otherExpense', label: '기타 비용', kind: 'expense', vat: true },
  { id: 'pension', label: '국민연금(소득공제)', kind: 'pension', vat: false },
  { id: 'private', label: '개인 지출(비용 아님)', kind: 'exclude', vat: false },
  { id: 'transfer', label: '이체·카드대금·세금납부(제외)', kind: 'exclude', vat: false },
  { id: 'nonBiz', label: '사업 무관 입금(예금이자·개인 입금)', kind: 'exclude', vat: false },
];
export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

// 기본 규칙. dir: in(들어온 돈만) / out(나간 돈만) / 없음(둘 다). 위에서부터 먼저 맞는 것
const CARD_COS = ['신한카드', '국민카드', 'KB카드', 'KB국민', '삼성카드', '현대카드', '롯데카드', '하나카드', '우리카드', 'BC카드', '비씨카드', 'NH카드', '농협카드', '씨티카드'];
export const DEFAULT_RULES = [
  // 세금 납부·카드대금은 비용이 아니다 (카드 내역과 이중으로 잡히지 않게)
  ...['부가가치세', '부가세', '종합소득세', '종소세', '국세', '지방소득세', '홈택스', '위택스', '카드대금', '카드결제', '결제대금'].map((kw) => ({ kw, cat: 'transfer', dir: 'out' })),
  ...CARD_COS.map((kw) => ({ kw, cat: 'transfer', dir: 'out' })),
  // 들어온 돈: 카드사·배달앱·결제대행 정산 = 매출
  ...[...CARD_COS, '배달의민족', '배민', '우아한형제들', '쿠팡이츠', '요기요', '스마트스토어', '네이버파이낸셜', '토스페이먼츠', 'KG이니시스', 'NICE', '나이스페이', 'KICC', 'KCP', '카드매출', '매출정산'].map((kw) => ({ kw, cat: 'sales', dir: 'in' })),
  ...['예금이자', '이자', '결산'].map((kw) => ({ kw, cat: 'nonBiz', dir: 'in' })),
  { kw: '국민연금', cat: 'pension', dir: 'out' },
  ...['건강보험', '국민건강', '자동차세', '재산세', '면허세', '주민세', '과태료'].map((kw) => ({ kw, cat: 'taxes', dir: 'out' })),
  ...['주유', '오일', 'S-OIL', '에스오일', 'GS칼텍스', 'SK에너지', '현대오일뱅크', '알뜰주유', '충전소', '주차', '하이패스', '톨게이트', '도로공사', '세차', '정비', '타이어', '카센터'].map((kw) => ({ kw, cat: 'car', dir: 'out' })),
  ...['택시', '카카오T', '카카오모빌리티', '코레일', 'KTX', 'SRT', '고속버스', '시외버스', '대한항공', '아시아나', '제주항공', '티머니'].map((kw) => ({ kw, cat: 'travel', dir: 'out' })),
  ...['SKT', 'SK텔레콤', 'KT통신', 'KT요금', '케이티', 'LGU', 'LG유플러스', '엘지유플러스', '유플러스', 'SK브로드밴드', '알뜰폰', '통신요금', '인터넷요금'].map((kw) => ({ kw, cat: 'telecom', dir: 'out' })),
  ...['임대료', '월세', '관리비', '임차료'].map((kw) => ({ kw, cat: 'rent', dir: 'out' })),
  ...['급여', '월급', '알바', '아르바이트', '상여'].map((kw) => ({ kw, cat: 'wage', dir: 'out' })),
  ...['화환', '꽃배달', '축의', '부의', '조의', '경조'].map((kw) => ({ kw, cat: 'entertain', dir: 'out' })),
  ...['광고', '네이버광고', '구글', 'GOOGLE', 'META', '페이스북', '인스타그램', '당근', '전단'].map((kw) => ({ kw, cat: 'ads', dir: 'out' })),
  ...['수수료', '세무', '회계', '법무', '노무', '변리'].map((kw) => ({ kw, cat: 'fee', dir: 'out' })),
  ...['화재보험', '배상책임', '손해보험', '보험료'].map((kw) => ({ kw, cat: 'insurance', dir: 'out' })),
  ...['대출이자', '이자'].map((kw) => ({ kw, cat: 'interest', dir: 'out' })),
  ...['다이소', '문구', '오피스디포', '알파문구', '사무용품', '프린터', '잉크', '토너'].map((kw) => ({ kw, cat: 'supplies', dir: 'out' })),
];

/** 비교용 정리: 대문자, 공백 하나로, (주)·주식회사 제거 */
export function normalizeDesc(s) {
  return String(s || '').toUpperCase().replace(/\(주\)|㈜|주식회사|\(유\)/g, '').replace(/\s+/g, ' ').trim();
}

/** 거래처 이름으로 쓸 '학습 키워드': 숫자·날짜·카드번호 조각을 빼고 남은 글자 */
export function learnKeyword(desc) {
  const k = normalizeDesc(desc).replace(/[0-9*#\-_/.:]+/g, ' ').replace(/\s+/g, ' ').trim();
  return k.length >= 2 ? k : normalizeDesc(desc);
}

function ruleMatches(rule, d, amount) {
  if (rule.dir === 'in' && amount <= 0) return false;
  if (rule.dir === 'out' && amount >= 0) return false;
  return d.includes(normalizeDesc(rule.kw));
}

/** 분류: 사용자가 가르친 규칙(긴 것부터) → 기본 규칙 → 미분류 */
export function classify(tx, userRules = []) {
  const d = normalizeDesc(tx.desc);
  const mine = [...userRules].sort((a, b) => b.kw.length - a.kw.length);
  for (const r of mine) if (ruleMatches(r, d, tx.amount)) return { cat: r.cat, by: 'mine' };
  for (const r of DEFAULT_RULES) if (ruleMatches(r, d, tx.amount)) return { cat: r.cat, by: 'auto' };
  return { cat: 'none', by: 'auto' };
}

/** 사용자가 고른 분류 → 규칙 하나 추가/교체 (같은 키워드·방향은 덮어씀) */
export function addRule(rules, desc, amount, cat) {
  const kw = learnKeyword(desc);
  const dir = amount > 0 ? 'in' : 'out';
  return [...rules.filter((r) => !(r.kw === kw && r.dir === dir)), { kw, cat, dir }];
}

/** 아직 사용자가 직접 고치지 않은 거래만 규칙으로 다시 분류 */
export function reclassify(txs, userRules) {
  const changed = [];
  for (const t of txs) {
    if (t.catBy === 'user') continue;
    const r = classify(t, userRules);
    if (r.cat !== t.cat || r.by !== t.catBy) changed.push({ ...t, cat: r.cat, catBy: r.by });
  }
  return changed;
}

export const isVatDeductible = (t) => (t.vat ?? CAT[t.cat]?.vat ?? false) && (CAT[t.cat]?.kind === 'expense');

/** 기간 [from, to] (YYYY-MM-DD 포함) */
export function periodRange(year, period) {
  const y = Number(year);
  if (period === 'h1') return { from: `${y}-01-01`, to: `${y}-06-30`, label: `${y}년 1기 (1~6월)` };
  if (period === 'h2') return { from: `${y}-07-01`, to: `${y}-12-31`, label: `${y}년 2기 (7~12월)` };
  if (/^m\d{1,2}$/.test(period || '')) {
    const m = Number(period.slice(1));
    const last = new Date(y, m, 0).getDate();
    const mm = String(m).padStart(2, '0');
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${last}`, label: `${y}년 ${m}월` };
  }
  return { from: `${y}-01-01`, to: `${y}-12-31`, label: `${y}년` };
}

export const inRange = (t, r) => t.date >= r.from && t.date <= r.to;

/** 기간 합계. 비용·수입은 부호를 합산하므로 취소·환불이 자동으로 빠진다 */
export function summarize(txs, range) {
  const list = range ? txs.filter((t) => inRange(t, range)) : txs;
  const byCat = {};
  let income = 0; let expense = 0; let pension = 0; let vatPurchase = 0; let excluded = 0;
  let noneCount = 0; let noneIn = 0; let noneOut = 0;
  for (const t of list) {
    const c = CAT[t.cat] || CAT.none;
    byCat[c.id] = (byCat[c.id] || 0) + t.amount;
    if (c.kind === 'income') income += t.amount;
    else if (c.kind === 'expense') { expense -= t.amount; if (isVatDeductible(t)) vatPurchase -= t.amount; }
    else if (c.kind === 'pension') pension -= t.amount;
    else if (c.kind === 'exclude') excluded += 1;
    else { noneCount++; if (t.amount > 0) noneIn += t.amount; else noneOut -= t.amount; }
  }
  const expenses = CATEGORIES.filter((c) => c.kind === 'expense' && byCat[c.id])
    .map((c) => ({ id: c.id, label: c.label, amount: -byCat[c.id] }))
    .sort((a, b) => b.amount - a.amount);
  return { count: list.length, income, expense, profit: income - expense, pension, vatPurchase, excluded, noneCount, noneIn, noneOut, expenses, byCat };
}

/**
 * 세금 계산에 넣을 장부 숫자.
 * 일반과세자: 매출·공제받는 매입은 부가세를 뺀 공급가액이 종소세 수입·비용 (부가세는 따로 내고 돌려받으므로)
 * 간이과세자·면세: 받은 돈·낸 돈 그대로
 */
export function bookFigures(txs, range, taxType = 'general') {
  const list = range ? txs.filter((t) => inRange(t, range)) : txs;
  const general = taxType === 'general';
  const ex = (amt) => amt - Math.round(amt / 11);
  let salesTotal = 0; let otherIncome = 0; let expenses = 0; let vatPurchaseTotal = 0; let pension = 0;
  for (const t of list) {
    const c = CAT[t.cat] || CAT.none;
    if (c.id === 'sales') salesTotal += t.amount;
    else if (c.kind === 'income') otherIncome += t.amount;
    else if (c.kind === 'expense') {
      const out = -t.amount;
      if (isVatDeductible(t)) { vatPurchaseTotal += out; expenses += general ? ex(out) : out; } else expenses += out;
    } else if (c.kind === 'pension') pension -= t.amount;
  }
  const revenue = (general ? ex(salesTotal) : salesTotal) + otherIncome;
  return { salesTotal, otherIncome, revenue, expenses, vatPurchaseTotal, pension };
}
