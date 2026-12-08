export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 1234567 → '1,234,567' */
export const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');
/** 금액 + 원 */
export const won = (n) => `${fmt(n)}원`;
/** 큰 금액 짧게: 12,345,678 → '1,234만 원' */
export function manwon(n) {
  const v = Math.round(Number(n) || 0);
  if (Math.abs(v) < 10_000) return won(v);
  return `${(v / 10_000).toLocaleString('ko-KR', { maximumFractionDigits: 0 })}만 원`;
}
/** 입력칸 글자 → 정수 (쉼표 허용) */
export function toInt(v) {
  const n = Number(String(v ?? '').replace(/[,\s원]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

let toastTimer = null;
export function toast(msg, kind = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, kind === 'error' ? 5000 : 3000);
}

/** 파일 내려받기 */
export function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** 엑셀에서 한글이 깨지지 않는 CSV (BOM 포함) */
export function toCsv(rows) {
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

export const thisYear = () => new Date().getFullYear();

/** 금액 입력칸: 칠 때마다 쉼표 넣기 */
export function bindMoneyInputs(root, onChange) {
  root.querySelectorAll('input[data-money]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const raw = inp.value.replace(/[^\d-]/g, '');
      inp.value = raw === '' || raw === '-' ? raw : fmt(Number(raw));
      onChange?.(inp);
    });
  });
}
