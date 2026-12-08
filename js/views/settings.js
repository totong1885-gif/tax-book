// 설정 탭: 과세유형·업종, 분류 규칙 관리, 백업·복원, 전체 삭제
import { esc, toast, download } from '../util.js';
import { RULES } from '../tax.js';
import { CAT, CATEGORIES, reclassify } from '../ledger.js';

export async function render(main, ctx) {
  const s = await ctx.settings();
  const rules = await ctx.db.getRules();

  main.innerHTML = `
    <section class="card form">
      <h2>사업자 정보</h2>
      <label>상호 <small>(선택, 화면 표시용)</small><input id="bizName" value="${esc(s.bizName)}" placeholder="예: 행복분식"></label>
      <fieldset><legend>과세유형</legend><div class="radios">
        ${[['general', '일반과세자', '부가세 1년 2번 (1월·7월)'], ['simple', '간이과세자', '연 매출 1억 400만 원 미만 · 1년 1번'], ['exempt', '면세사업자', '학원·병원 등 부가세 없음']]
          .map(([v, l, d]) => `<label class="radio"><input type="radio" name="taxType" value="${v}" ${s.taxType === v ? 'checked' : ''}><span>${l}<small>${d}</small></span></label>`).join('')}
      </div><small>사업자등록증에 적혀 있습니다.</small></fieldset>
      <label>업종 <small>(간이과세자 부가가치율)</small><select id="industry">
        ${Object.entries(RULES.industries).map(([k, v]) => `<option value="${k}" ${s.industry === k ? 'selected' : ''}>${esc(v.label)} (${Math.round(v.rate * 100)}%)</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="hasEmployees" ${s.hasEmployees ? 'checked' : ''}> 직원(알바 포함)이 있음 <small>원천세 일정 표시</small></label>
    </section>

    <section class="card">
      <h2>내가 가르친 분류 규칙 <small class="muted">${rules.length}개</small></h2>
      <p class="small muted">장부에서 분류를 고치면 그 거래처 이름이 규칙으로 저장됩니다.</p>
      <div class="rows">${rules.map((r, i) => `<div class="row"><span class="who">${esc(r.kw)}<small>${r.dir === 'in' ? '들어온 돈' : '나간 돈'}</small></span>
        <select data-rule="${i}">${CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === r.cat ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
        <button class="btn sq" data-rule-del="${i}" aria-label="규칙 삭제">✕</button></div>`).join('') || '<p class="muted small">아직 없습니다.</p>'}</div>
      <div class="actions"><button class="btn" id="reapply">규칙으로 장부 다시 분류</button></div>
      <p class="small muted">다시 분류해도 장부에서 직접 고른 거래는 그대로 둡니다.</p>
    </section>

    <section class="card">
      <h2>백업</h2>
      <p class="small muted">자료는 이 기기 브라우저에만 저장됩니다. 휴대폰을 바꾸거나 브라우저 데이터를 지우면 사라지니 <b>가끔 백업 파일을 받아 두세요.</b></p>
      <div class="actions">
        <button class="btn primary" id="backup">⬇️ 백업 파일 받기</button>
        <label class="btn">⬆️ 백업에서 복원<input type="file" id="restore" accept=".json,application/json" hidden></label>
      </div>
    </section>

    <section class="card danger-card">
      <h2>모든 자료 지우기</h2>
      <p class="small">장부·규칙·입력값·설정이 모두 지워집니다. 되돌릴 수 없습니다.</p>
      <button class="btn danger" id="wipe">전부 지우기</button>
    </section>

    <section class="card small muted">
      <p>세금 계산 기준 확인일: ${RULES.checked}. 이 앱은 신고를 대신하지 않으며, 결과는 참고용 추정입니다. 중요한 결정은 세무사·국세청(☎126)에 확인하세요.</p>
    </section>`;

  const save = async (patch) => { await ctx.db.saveSettings({ ...s, ...patch }); Object.assign(s, patch); toast('저장했습니다'); };
  main.querySelector('#bizName').addEventListener('change', (e) => save({ bizName: e.target.value.trim() }).then(() => ctx.refreshChrome()));
  main.querySelectorAll('[name=taxType]').forEach((r) => r.addEventListener('change', () => save({ taxType: r.value })));
  main.querySelector('#industry').addEventListener('change', (e) => save({ industry: e.target.value }));
  main.querySelector('#hasEmployees').addEventListener('change', (e) => save({ hasEmployees: e.target.checked }));

  main.querySelectorAll('[data-rule]').forEach((sel) => sel.addEventListener('change', async () => {
    rules[+sel.dataset.rule].cat = sel.value;
    await ctx.db.saveRules(rules);
    toast(`'${rules[+sel.dataset.rule].kw}' → ${CAT[sel.value].label}`);
  }));
  main.querySelectorAll('[data-rule-del]').forEach((b) => b.addEventListener('click', async () => {
    rules.splice(+b.dataset.ruleDel, 1);
    await ctx.db.saveRules(rules);
    ctx.refresh();
  }));
  main.querySelector('#reapply').addEventListener('click', async () => {
    const changed = reclassify(await ctx.db.allTx(), rules);
    await ctx.db.putTx(changed);
    toast(`${changed.length}건 다시 분류했습니다`);
  });

  main.querySelector('#backup').addEventListener('click', async () => {
    const data = await ctx.db.exportAll();
    const d = new Date();
    download(`세무장부_백업_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`, JSON.stringify(data), 'application/json');
  });
  main.querySelector('#restore').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const err = ctx.db.validateBackup(data);
      if (err) { toast(err, 'error'); return; }
      if (!confirm(`백업(거래 ${data.tx.length}건)으로 지금 자료를 모두 바꿀까요?`)) return;
      await ctx.db.importAll(data);
      toast('복원했습니다');
      ctx.refresh();
    } catch (er) { toast('백업 파일을 읽지 못했습니다: ' + er.message, 'error'); }
  });
  main.querySelector('#wipe').addEventListener('click', async () => {
    if (!confirm('장부·규칙·설정을 모두 지울까요? 되돌릴 수 없습니다.')) return;
    await ctx.db.wipe();
    toast('모두 지웠습니다');
    ctx.refresh();
  });
}
