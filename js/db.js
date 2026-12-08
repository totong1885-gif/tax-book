// IndexedDB 저장소. 쓸 수 없는 환경(사생활 보호 모드 등)이면 메모리에 저장해 앱이 멈추지 않게 한다.
// 저장하는 것: 설정, 거래(날짜·내용·금액·분류), 내가 가르친 분류 규칙, 계산 화면 입력값. 서버로 보내는 것은 없다.
const DB_NAME = 'taxbook';
const DB_VERSION = 1;
export const STORES = ['kv', 'tx'];

export const DEFAULT_SETTINGS = {
  bizName: '',
  taxType: 'general', // general 일반과세 / simple 간이과세 / exempt 면세
  industry: 'service', // 간이과세 부가가치율 업종
  hasEmployees: false,
};

let dbPromise = null;
let memory = null;

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const done = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const finished = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB 미지원')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('다른 창에서 앱이 열려 있습니다'));
  }).catch((e) => {
    console.warn('IndexedDB 사용 불가, 메모리 저장소 사용:', e);
    memory = Object.fromEntries(STORES.map((s) => [s, new Map()]));
    return null;
  });
  return dbPromise;
}

export const isMemoryMode = async () => (await open()) === null;

async function getAll(store) {
  const d = await open();
  if (!d) return [...memory[store].values()].map(clone);
  return done(d.transaction(store).objectStore(store).getAll());
}
async function getOne(store, id) {
  const d = await open();
  if (!d) return clone(memory[store].get(id));
  return done(d.transaction(store).objectStore(store).get(id));
}
async function putMany(store, items) {
  const d = await open();
  if (!d) { for (const it of items) memory[store].set(it.id, clone(it)); return; }
  const tx = d.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const it of items) os.put(it);
  await finished(tx);
}
async function delMany(store, ids) {
  const d = await open();
  if (!d) { for (const id of ids) memory[store].delete(id); return; }
  const tx = d.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const id of ids) os.delete(id);
  await finished(tx);
}
async function clearStore(store) {
  const d = await open();
  if (!d) { memory[store].clear(); return; }
  const tx = d.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  await finished(tx);
}

export async function kvGet(key, fallback) {
  const r = await getOne('kv', key);
  return r === undefined ? fallback : r.value;
}
export const kvSet = (key, value) => putMany('kv', [{ id: key, value }]);

export async function getSettings() { return { ...DEFAULT_SETTINGS, ...(await kvGet('settings', {})) }; }
export const saveSettings = (s) => kvSet('settings', s);
export const getRules = () => kvGet('rules', []);
export const saveRules = (r) => kvSet('rules', r);

export async function allTx() {
  const list = await getAll('tx');
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}
/** 새 거래만 넣는다 (같은 id는 건너뜀) */
export async function addTx(items) {
  const have = new Set((await getAll('tx')).map((t) => t.id));
  const fresh = items.filter((t) => !have.has(t.id));
  await putMany('tx', fresh);
  return { added: fresh.length, skipped: items.length - fresh.length };
}
export const putTx = (items) => putMany('tx', items);
export const deleteTx = (ids) => delMany('tx', ids);

/** 백업 파일 내용 */
export async function exportAll() {
  return { app: 'taxbook', version: 1, exportedAt: new Date().toISOString(), kv: await getAll('kv'), tx: await getAll('tx') };
}
export function validateBackup(data) {
  if (!data || data.app !== 'taxbook') return '이 앱의 백업 파일이 아닙니다';
  if (!Array.isArray(data.kv) || !Array.isArray(data.tx)) return '백업 파일 형식이 맞지 않습니다';
  if (data.tx.some((t) => !t || typeof t.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || !Number.isFinite(t.amount))) return '거래 자료에 잘못된 줄이 있습니다';
  return null;
}
export async function importAll(data) {
  const err = validateBackup(data);
  if (err) throw new Error(err);
  await clearStore('kv'); await clearStore('tx');
  await putMany('kv', data.kv); await putMany('tx', data.tx);
}
export async function wipe() { await clearStore('kv'); await clearStore('tx'); }
