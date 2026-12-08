// 통장·카드 내역 파일(CSV) 또는 엑셀에서 복사한 표를 거래 목록으로 바꾼다. 순수 함수.

/** 파일 바이트 → 글자. 은행 CSV는 대개 EUC-KR(CP949)이라 UTF-8이 깨지면 EUC-KR로 다시 읽는다 */
export function decodeBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(u8);
  }
}

/** CSV/TSV → 2차원 배열. 큰따옴표·따옴표 안 줄바꿈 처리. 구분자는 탭/쉼표 중 많은 쪽 */
export function parseTable(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const sample = src.split('\n').slice(0, 30).join('\n');
  const tabs = (sample.match(/\t/g) || []).length;
  const commas = (sample.match(/,/g) || []).length;
  const sep = tabs > 0 && tabs >= commas / 3 ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

/** '2026.01.05', '2026-1-5 13:20', '20260105', '26/01/05' → '2026-01-05' (못 읽으면 null) */
export function parseDate(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
  if (!m) m = t.match(/^(\d{4})(\d{2})(\d{2})(?!\d)/);
  if (!m) {
    const y2 = t.match(/^(\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})(?!\d)/);
    if (y2) m = [y2[0], `20${y2[1]}`, y2[2], y2[3]];
  }
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** '1,234,000', '-5,000원', '(5,000)', '₩12,000' → 정수 (못 읽으면 null) */
export function parseAmount(s) {
  let t = String(s ?? '').trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/[,\s원₩]/g, '');
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); } else if (t.startsWith('+')) t = t.slice(1);
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Math.round(Number(t));
  return neg ? -n : n;
}

const H = {
  date: ['거래일시', '거래일자', '거래일', '이용일시', '이용일자', '이용일', '승인일시', '승인일자', '승인일', '매출일', '결제일자', '일자', '일시', '날짜'],
  desc: ['가맹점명', '가맹점', '이용가맹점', '이용처', '이용하신곳', '기재내용', '거래내용', '내용', '거래처', '받는분', '보낸분', '상호', '내역', '적요', '메모', '비고'],
  in: ['입금액', '입금금액', '맡기신금액', '입금', '받은금액'],
  out: ['출금액', '출금금액', '찾으신금액', '출금', '지급액', '지급금액', '보낸금액'],
  amount: ['이용금액', '승인금액', '매출금액', '결제금액', '청구금액', '거래금액', '금액'],
};
const SKIP_HEADER = /잔액|수수료|할부|포인트|이자율|환율|외화|해외|원금|예정|누적/;
const norm = (s) => String(s || '').replace(/[\s()[\]]/g, '');

function findCol(header, keys, used) {
  for (const k of keys) {
    const i = header.findIndex((h, idx) => !used.has(idx) && norm(h).includes(k) && !(keys !== H.date && SKIP_HEADER.test(norm(h))));
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * 제목 줄 찾기 + 열 자동 판별.
 * @returns {{headerRow, header, date, desc:number[], in, out, amount, kind:'bank'|'card'|null}}
 */
export function detectColumns(rows) {
  const limit = Math.min(rows.length, 25);
  for (let r = 0; r < limit; r++) {
    const header = rows[r].map((c) => String(c || ''));
    const used = new Set();
    const date = findCol(header, H.date, used);
    if (date < 0) continue;
    used.add(date);
    const inc = findCol(header, H.in, used);
    if (inc >= 0) used.add(inc);
    const out = findCol(header, H.out, used);
    if (out >= 0) used.add(out);
    const amount = inc >= 0 && out >= 0 ? -1 : findCol(header, H.amount, used);
    if (amount >= 0) used.add(amount);
    if (!(inc >= 0 && out >= 0) && amount < 0) continue;
    const desc = [];
    for (const k of H.desc) {
      header.forEach((h, idx) => { if (!used.has(idx) && !desc.includes(idx) && norm(h).includes(k)) desc.push(idx); });
    }
    return { headerRow: r, header, date, desc: desc.slice(0, 3), in: inc, out, amount, kind: inc >= 0 && out >= 0 ? 'bank' : 'card' };
  }
  return { headerRow: -1, header: [], date: -1, desc: [], in: -1, out: -1, amount: -1, kind: null };
}

/** 짧은 해시(FNV-1a) — 같은 파일을 두 번 올려도 같은 거래가 두 번 들어가지 않게 id로 쓴다 */
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/**
 * 표 → 거래. amount는 들어오면 +, 나가면 −.
 * map.kind: 'bank'(입금/출금 열), 'card'(이용금액 = 지출, 음수는 취소), 'signed'(금액 부호 그대로)
 * @returns {{txs, skipped}}
 */
export function rowsToTransactions(rows, map, { source = map.kind === 'card' ? 'card' : 'bank', account = '' } = {}) {
  const txs = [];
  let skipped = 0;
  const seen = new Map();
  for (let r = map.headerRow + 1; r < rows.length; r++) {
    const row = rows[r];
    const date = parseDate(row[map.date]);
    let amount = null;
    if (map.kind === 'bank') {
      const a = parseAmount(row[map.in]) || 0;
      const b = parseAmount(row[map.out]) || 0;
      amount = a - b;
    } else {
      const v = parseAmount(row[map.amount]);
      amount = v === null ? null : (map.kind === 'card' ? -v : v);
    }
    if (!date || !amount) { skipped++; continue; }
    const desc = [...new Set(map.desc.map((i) => String(row[i] || '').trim()).filter(Boolean))].join(' ') || '(내용 없음)';
    const key = `${account}|${date}|${desc}|${amount}`;
    const n = (seen.get(key) || 0) + 1; // 같은 날 같은 금액 같은 내용이 여러 번이면 순번으로 구분
    seen.set(key, n);
    txs.push({ id: 't' + hash(`${key}|${n}`), date, desc, amount, source, account });
  }
  return { txs, skipped };
}
