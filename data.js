export const $ = (selector, root = document) => root.querySelector(selector);
export const esc = (value = '') => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const amountFormat = new Intl.NumberFormat('vi-VN');
export const money = amount => `${amountFormat.format(amount || 0)} ₫`;
export const dateKey = (date = new Date()) => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')
].join('-');
export const asDate = date => new Date(`${date.length === 7 ? date + '-01' : date}T12:00:00`);
export const shiftDay = (date, diff) => {
  const result = asDate(date);
  result.setDate(result.getDate() + diff);
  return dateKey(result);
};
export const shiftMonth = (month, diff) => {
  const result = asDate(month);
  result.setMonth(result.getMonth() + diff);
  return dateKey(result).slice(0, 7);
};
export const shortDate = date => asDate(date).toLocaleDateString('vi-VN', {day:'numeric', month:'numeric'});
export const longDate = date => asDate(date).toLocaleDateString('vi-VN', {weekday:'long', day:'numeric', month:'numeric'});
export const monthName = month => 'Tháng ' + Number(month.slice(5)) + ', ' + month.slice(0, 4);
export const uid = () => globalThis.crypto?.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
export const findCategory = (state, id) => state.categories.find(item => item.id === id);
export const findWallet = (state, id) => state.wallets.find(item => item.id === id);
export const titleOf = (state, entry) => entry.note || findCategory(state, entry.categoryId)?.name || 'Giao dịch';
export const validDate = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && dateKey(asDate(date)) === date;
export const safeImage = image => typeof image === 'string' && /^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(image) ? image : '';
export const total = entries => entries.reduce((sum, item) => sum + item.amount, 0);
export function totals(entries) {
  return entries.reduce((result, item) => {
    result[item.type] += item.amount;
    return result;
  }, {income:0, expense:0});
}
export function folded(text) {
  return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd');
}
export function filteredEntries(state, {month, day, wallet, type, category, search, trip} = {}) {
  const term = folded(search || '').trim();
  return state.entries.filter(entry =>
    (!month || entry.date.startsWith(month)) && (!day || entry.date === day) &&
    (!wallet || entry.walletId === wallet) && (!type || entry.type === type) &&
    (!category || entry.categoryId === category) && (!trip || entry.tripId === trip) &&
    (!term || folded([
      titleOf(state, entry), entry.amount, money(entry.amount), entry.date, findCategory(state, entry.categoryId)?.name,
      findWallet(state, entry.walletId)?.name
    ].join(' ')).includes(term))
  ).sort((a,b) => b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || (b.created || 0) - (a.created || 0));
}
export function parseMoney(value, options = {}) {
  const clean = String(value ?? '').trim().replace(/[.,\s₫đ]/gi,'');
  if (!clean && options.empty) return 0;
  const pattern = options.negative ? /^-?\d+$/ : /^\d+$/;
  const number = Number(clean);
  if (!pattern.test(clean) || !Number.isSafeInteger(number) || Math.abs(number) > 999999999999 || (!options.empty && number <= 0)) {
    throw new Error('Nhập số tiền hợp lệ bằng đồng Việt Nam.');
  }
  return number;
}
export function createState() {
  return {
    version: 1, entries: [], transfers: [], extras: {}, budgets: [], settings: {theme:'dark'},
    wallets: [{id:'cash',name:'Tiền mặt',emoji:'💵',opening:0},{id:'bank',name:'Ngân hàng',emoji:'🏦',opening:0}],
    categories: [
      ['food','Ăn uống','🍜','expense','#f6ac73'],['coffee','Cà phê','☕','expense','#d0a083'],
      ['shop','Mua sắm','🛍️','expense','#b49af7'],['travel','Di chuyển','🛵','expense','#70b9f5'],
      ['bill','Hóa đơn','💡','expense','#f4d77c'],['fun','Giải trí','🎬','expense','#f69bc3'],
      ['home','Nhà cửa','🏡','expense','#93dca7'],['health','Sức khỏe','💊','expense','#ee8389'],
      ['other-expense','Chi khác','✨','expense','#a5a9ce'],['salary','Lương','💰','income','#a8e68f'],
      ['bonus','Thưởng','🎁','income','#f3c782'],['other-income','Thu khác','🌱','income','#85d9c4']
    ].map(([id,name,emoji,type,color]) => ({id,name,emoji,type,color}))
  };
}

let databasePromise;
let ledgerKey = 'state';
export function useAccountLedger(id) {
  ledgerKey = id ? 'account:' + id : 'state';
}
function database() {
  if (!databasePromise) databasePromise = new Promise((resolve, reject) => {
    const open = indexedDB.open('so-tieu-ledger', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('ledger');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return databasePromise;
}
export async function accessState(change) {
  const key = ledgerKey;
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('ledger', change ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('ledger');
    const request = store.get(key);
    let result;
    let failure;
    request.onsuccess = () => {
      try {
        const current = request.result || createState();
        result = change ? change(current) || current : current;
        if (change) store.put(result, key);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = transaction.onerror = () => reject(failure || transaction.error || new Error('Không lưu được dữ liệu.'));
  });
}

export function validateBackup(file) {
  const state = file?.app === 'so-tieu' ? file.state : null;
  if (!state || state.version !== 1 || !Array.isArray(state.entries) ||
      !Array.isArray(state.budgets) || !Array.isArray(state.wallets) || !Array.isArray(state.categories) ||
      !state.wallets.length || typeof state.extras !== 'object' || !state.extras ||
      typeof state.settings !== 'object' || !state.settings) {
    throw new Error('Tệp này không phải bản sao lưu Sổ Tiêu.');
  }
  const kinds = new Set(['expense','income']);
  const integer = value => Number.isSafeInteger(value) && Math.abs(value) <= 999999999999;
  const hasId = item => item && typeof item.id === 'string' && item.id.length > 0;
  const distinct = list => list.every(hasId) && new Set(list.map(item => item.id)).size === list.length;
  const valid = distinct(state.entries) && distinct(state.budgets) && distinct(state.categories) && distinct(state.wallets) &&
    state.categories.every(item => typeof item.name === 'string' && kinds.has(item.type)) &&
    state.wallets.every(item => typeof item.name === 'string' && integer(item.opening)) &&
    state.entries.every(item => integer(item.amount) && item.amount > 0 && kinds.has(item.type) && validDate(item.date) &&
      typeof item.note === 'string' && state.wallets.some(wallet => wallet.id === item.walletId) &&
      state.categories.some(category => category.id === item.categoryId && category.type === item.type) &&
      (!item.image || safeImage(item.image))) &&
    state.budgets.every(item => integer(item.amount) && item.amount > 0 && /^\d{4}-(0[1-9]|1[0-2])$/.test(item.month) &&
      (!item.categoryId || state.categories.some(category => category.id === item.categoryId && category.type === 'expense'))) &&
    Object.values(state.extras).every(Array.isArray) && ['dark','light','plum'].includes(state.settings.theme);
  const transfers = state.transfers ?? [];
  const transferValid = Array.isArray(transfers) && distinct(transfers) && transfers.every(item=>
    integer(item.amount) && item.amount > 0 && validDate(item.date) && item.from !== item.to &&
    typeof item.note === 'string' && findWallet(state,item.from) && findWallet(state,item.to));
  const categoryTypesValid = [...kinds].every(type=>state.categories.some(item=>item.type === type));
  if (!valid || !transferValid || !categoryTypesValid) throw new Error('Bản sao lưu có dữ liệu giao dịch hoặc cấu hình không hợp lệ.');
  return state;
}

export async function compactImage(file) {
  if (!file || file.size > 35 * 1024 * 1024) throw new Error('Chọn ảnh nhỏ hơn 35 MB.');
  const objectUrl = URL.createObjectURL(file);
  try {
    const picture = new Image();
    await new Promise((resolve, reject) => {
      picture.onload = resolve;
      picture.onerror = () => reject(new Error('Không mở được ảnh. Hãy thử ảnh JPEG, PNG hoặc ảnh chụp màn hình.'));
      picture.src = objectUrl;
    });
    const ratio = Math.min(1, 1860 / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * ratio));
    canvas.height = Math.max(1, Math.round(picture.height * ratio));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(picture,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg', .86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
export function download(contents, filename, mime) {
  const url = URL.createObjectURL(new Blob([contents], {type:mime}));
  const link = Object.assign(document.createElement('a'), {href:url,download:filename});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
