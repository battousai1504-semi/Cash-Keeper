import {$,esc,money,dateKey,shiftDay,shiftMonth,longDate,uid,findCategory,findWallet,
  titleOf,validDate,safeImage,parseMoney,accessState,useAccountLedger,validateBackup,compactImage,download,filteredEntries} from './data.js';
import {nav,top,home,calendar,wallets,report,settings,icon,iconButton,typeTabs,searchResults} from './views.js';
import {updateFinanceTool,deleteFinanceItem,applyDueRecurring,validateFinanceExtras} from './finance.js';

import {accountGate,openAccount} from './auth.js';

const screen = $('#screen');
const sheet = $('#sheet');
const today = dateKey();
const ui = {view:'home',homeMode:'month',day:today,month:today.slice(0,7),wallet:'',tool:''};
const pages = {home,calendar,wallets,report,settings};
const stickers = ['🍜','☕','🛍️','🛵','💡','🎬','🏡','💊','✨','💰','🎁','🌱','🍰','✈️','🧋','🛒','💻','📚','🐷','🧾','🏦','💵','💳','🌿'];
let state;
let draft;
let toastTimer;
let busy = false;
let searchFilters = {};
let scanOperation = 0;
let dialogReturn;
const searchSource = {query:'',type:'',wallet:'',month:'',category:''};

function notify(message, error = false) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.dataset.error = String(error);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>toast.classList.remove('show'),3600);
}
function render() {
  if (!state) return;
  document.documentElement.dataset.theme = state.settings.theme;
  $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  $('#top').innerHTML = top(ui);
  $('#nav').innerHTML = nav(ui.view);
  screen.innerHTML = pages[ui.view](state,ui);
}
function navigate(view, tool = '') {
  ui.view = pages[view] ? view : 'home';
  ui.tool = tool;
  render();
  window.scrollTo(0,0);
  screen.focus({preventScroll:true});
}
function setDay(date) {
  ui.day = date;
  ui.month = date.slice(0,7);
}
async function commit(callback, message, {close = true} = {}) {
  if (busy) return false;
  busy = true;
  try {
    state = await accessState(callback);
    if (close) closeSheet();
    render();
    if (message) notify(message);
    return true;
  } catch (error) {
    showError(error);
    return false;
  } finally {
    busy = false;
  }
}
function showError(error) {
  const message = error?.name === 'QuotaExceededError' ? 'Thiết bị hết chỗ lưu. Hãy sao lưu sổ rồi giải phóng dung lượng.' :
    (error?.message || 'Có lỗi khi xử lý. Thử lại nhé.');
  if (!sheet.open) {
    notify(message,true);
    return;
  }
  let alert = $('.form-error',sheet);
  if (!alert) {
    alert = Object.assign(document.createElement('p'),{className:'form-error'});
    alert.setAttribute('role','alert');
    $('.sheet-body',sheet).prepend(alert);
  }
  alert.textContent = message;
  alert.hidden = false;
  alert.scrollIntoView({block:'nearest'});
}
function showSheet(title, body, {className = '', restore = true} = {}) {
  if (!sheet.open && restore) dialogReturn = document.activeElement;
  sheet.className = className;
  sheet.innerHTML = `<header class="sheet-head"><h2 id="sheet-title">${esc(title)}</h2>${iconButton('close','Đóng','close')}</header><div class="sheet-body">${body}</div>`;
  if (!sheet.open) sheet.showModal();
  sheet.querySelector('.sheet-body').scrollTop = 0;
}
function closeSheet() {
  draft = undefined;
  ++scanOperation;
  if (sheet.open) sheet.close();
  if (dialogReturn?.isConnected) dialogReturn.focus({preventScroll:true});
}
const formError = '<p class="form-error" role="alert" hidden></p>';
const form = (name, body, submit, attributes = '') => `<form class="stack-form" data-form="${name}" ${attributes}>${body}${formError}<button type="submit" class="primary-button">${submit}</button></form>`;
const input = (label,name,value,attributes = '') => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(value)}" ${attributes}></label>`;
const options = (items,value) => items.map(item => `<option value="${esc(item.id)}" ${item.id === value ? 'selected' : ''}>${esc(item.emoji ? item.emoji+' ' : '')}${esc(item.name)}</option>`).join('');
const select = (label,name,items,value) => `<label class="field"><span>${label}</span><select name="${name}">${options(items,value)}</select></label>`;
const moneyInput = (label,name,value) => input(label,name,value,'inputmode="numeric" required maxlength="20" placeholder="0 ₫"');
const deleteButton = (action,id,label = 'Xóa') => `<button type="button" class="danger-button" data-action="${action}" data-id="${esc(id)}">${icon('trash',17)} ${label}</button>`;
const fileInputs = `<input id="pick-camera" type="file" accept="image/*" capture="environment" hidden>
  <input id="pick-album" type="file" accept="image/*" hidden>`;
function startEntry({id, date, scan = false} = {}) {
  const entry = state.entries.find(item=>item.id === id);
  draft = entry ? {...entry} : {
    id:'',type:'expense',amount:'',categoryId:'food',date:date || dateKey(),time:'',
    note:'',walletId:ui.wallet || state.wallets[0].id,image:'',tripId:''
  };
  if (scan) showCapture();
  else renderEntry();
}
function showCapture() {
  showSheet('Quét biên lai', `<div class="capture-hero"><span>${icon('cam',32)}</span><p>Chụp hóa đơn hoặc chọn ảnh chuyển khoản. Sổ Tiêu sẽ thử điền số tiền, ngày giờ và nội dung.</p></div>
    <div class="capture-grid">
      <button class="primary-button" type="button" data-action="camera">${icon('cam',19)} Chụp ảnh</button>
      <button type="button" class="soft-button" data-action="album">${icon('image',19)} Chọn ảnh</button>
    </div><button type="button" class="text-button center full" data-action="ocr-text">Dán chữ từ Live Text</button>
    <button type="button" class="text-button center full muted" data-action="entry-manual">Nhập tay</button>
    ${fileInputs}<p class="muted small privacy-note">${icon('check',15)} Ảnh được đọc và lưu trên thiết bị.</p>`);
}
function syncDraft() {
  const entryForm = $('form[data-form="entry"]',sheet);
  if (!draft || !entryForm) return;
  const data = new FormData(entryForm);
  for (const key of ['amount','note','date','time','walletId','categoryId','tripId']) {
    if (data.has(key)) draft[key] = String(data.get(key));
  }
}
function renderEntry() {
  if (!draft) return;
  const editing = Boolean(draft.id);
  const image = safeImage(draft.image);
  const categories = state.categories.filter(item=>item.type === draft.type);
  const events = (state.extras.trips || []).map(item=>({id:item.id,name:item.name,emoji:'🧳'}));
  const amount = draft.amount && typeof draft.amount === 'number' ? new Intl.NumberFormat('vi-VN').format(draft.amount) : draft.amount;
  showSheet(editing ? 'Sửa giao dịch' : 'Giao dịch mới', `
    ${typeTabs(draft.type)}
    ${draft.status ? `<p class="scan-status ${draft.scanning ? 'scanning' : ''}">${icon(draft.scanning ? 'spark' : 'receipt',16)} <span id="ocr-status">${esc(draft.status)}</span></p>` : ''}
    ${form('entry',`
    <label class="field entry-amount"><span>Số tiền</span><span class="amount-input"><input name="amount" value="${esc(amount)}" inputmode="numeric" required maxlength="20" placeholder="0" autocomplete="off"><span>₫</span></span></label>
    <div class="form-grid">${select('Danh mục','categoryId',categories,draft.categoryId)}${select('Ví','walletId',state.wallets,draft.walletId)}</div>
    <div class="form-grid">${input('Ngày','date',draft.date,'type="date" required')}${input('Giờ','time',draft.time,'type="time"')}</div>
    ${input('Nội dung','note',draft.note,'placeholder="VD. Cà phê sáng" maxlength="240" autocomplete="off"')}
    ${events.length ? select('Chuyến đi / sự kiện','tripId',[{id:'',name:'Không chọn'},...events],draft.tripId || '') : ''}
    <div class="attachment"><span>Ảnh giao dịch</span>
      ${image ? `<div class="attachment-preview"><img src="${image}" alt="Ảnh giao dịch"><div>
        <button type="button" class="text-button" data-action="ocr-run" ${draft.scanning ? 'disabled' : ''}>${icon('spark',17)} Đọc ảnh</button>
        <button type="button" class="text-button muted" data-action="remove-image">${icon('trash',16)} Bỏ ảnh</button>
      </div></div>` : `<div class="capture-grid">
        <button type="button" class="soft-button" data-action="camera">${icon('cam',18)} Chụp ảnh</button>
        <button type="button" class="soft-button" data-action="album">${icon('image',18)} Chọn ảnh</button></div>`}
    </div>
    ${fileInputs}`,editing ? 'Lưu thay đổi' : 'Lưu giao dịch')}
    ${editing ? deleteButton('entry-delete',draft.id,'Xóa giao dịch') : ''}
  `);
}
async function readPhoto() {
  if (!draft?.image || draft.scanning) return;
  syncDraft();
  const current = draft;
  const operation = ++scanOperation;
  current.scanning = true;
  current.status = 'Đang đọc ảnh…';
  renderEntry();
  try {
    const {recognizeReceipt} = await import('./ocr.js');
    const result = await recognizeReceipt(current.image, progress => {
      if (operation === scanOperation && draft === current && $('#ocr-status')) {
        $('#ocr-status').textContent = `Đang đọc ảnh… ${Math.round(progress * 100)}%`;
      }
    });
    if (operation !== scanOperation || draft !== current) return;
    syncDraft();
    applyReceipt(result);
  } catch (error) {
    if (draft === current && operation === scanOperation) {
      current.status = 'Chưa đọc được ảnh. Có thể chỉnh tay hoặc thử lại khi có mạng.';
    }
  } finally {
    if (draft === current && operation === scanOperation) {
      current.scanning = false;
      renderEntry();
    }
  }
}
function applyReceipt(result) {
  if (result.amount) draft.amount = result.amount;
  if (result.date) draft.date = result.date;
  if (result.time) draft.time = result.time;
  if (result.note) draft.note = result.note;
  draft.status = result.amount || result.date || result.note ? 'Kiểm tra thông tin đọc được trước khi lưu.' :
    'Chưa nhận ra thông tin giao dịch. Thử ảnh rõ hơn hoặc điền tay.';
}
function showGallery() {
  const images = filteredEntries(state,{month:ui.month,wallet:ui.wallet}).filter(item=>safeImage(item.image));
  showSheet('Ảnh giao dịch', images.length ? `<div class="photo-grid">${images.map(item=>
    `<button type="button" data-action="detail" data-id="${esc(item.id)}" data-gallery="month" aria-label="${esc(titleOf(state,item))}, ${money(item.amount)}">
      <img src="${safeImage(item.image)}" alt="" loading="lazy"><span>${item.type === 'income' ? '+' : '−'}${money(item.amount)}</span>
    </button>`).join('')}</div>` : '<div class="panel empty"><strong>Tháng này chưa có ảnh giao dịch.</strong></div>', {className:'detail-sheet'});
}
function entryDetail(id, mode) {
  const entry = state.entries.find(item=>item.id === id);
  if (!entry) return;
  const category = findCategory(state,entry.categoryId);
  const wallet = findWallet(state,entry.walletId);
  const image = safeImage(entry.image);
  const photoList = filteredEntries(state,{...(mode === 'month' ? {month:ui.month} : {day:entry.date}),wallet:ui.wallet}).filter(item=>safeImage(item.image));
  const index = photoList.findIndex(item=>item.id === id);
  showSheet('Chi tiết giao dịch', `<div class="detail-hero ${image ? 'has-image' : ''}">
    ${image ? `<img src="${image}" alt="Ảnh đính kèm giao dịch">` : `<span class="detail-emoji">${esc(category?.emoji || '🧾')}</span>`}
    ${index >= 0 && photoList.length > 1 ? `<div class="gallery-controls">
      ${iconButton('back','Ảnh trước','detail','data-gallery="'+esc(mode || '')+'" data-id="'+esc(photoList[(index+photoList.length-1)%photoList.length].id)+'"')}
      <span>${index+1} / ${photoList.length}</span>
      ${iconButton('next','Ảnh sau','detail','data-gallery="'+esc(mode || '')+'" data-id="'+esc(photoList[(index+1)%photoList.length].id)+'"')}
    </div>` : ''}
  </div>
  <div class="detail-copy"><span>${esc(category?.name)} · ${esc(wallet?.name)}</span><h3>${esc(titleOf(state,entry))}</h3>
  <strong class="${entry.type}">${entry.type === 'income' ? '+' : '−'}${money(entry.amount)}</strong><p>${esc(longDate(entry.date))}${entry.time ? ' · '+esc(entry.time) : ''}</p></div>
  ${mode === 'month' ? `<button type="button" class="text-button" data-action="gallery">${icon('back',16)} Tất cả ảnh</button>` : ''}
  <div class="capture-grid"><button type="button" class="primary-button" data-action="entry-edit" data-id="${esc(id)}">${icon('edit',17)} Chỉnh sửa</button>
  <button type="button" class="soft-button" data-action="share" data-id="${esc(id)}">${icon('share',17)} Chia sẻ</button></div>
  ${deleteButton('entry-delete',id,'Xóa giao dịch')}`,{className:'detail-sheet'});
}
function showSearch(overrides, redraw = false) {
  if (overrides) searchFilters = {...searchSource,...overrides};
  if (!redraw && !overrides) searchFilters = {...searchSource};
  const displayed = searchFilters;
  showSheet('Tìm giao dịch', `<div class="search-form">
    <label class="search-input">${icon('search',19)}<input id="query" type="search" placeholder="Nội dung, số tiền, danh mục" value="${esc(displayed.query)}" aria-label="Tìm giao dịch"></label>
    <div class="form-grid">${select('Loại','search-type',[{id:'',name:'Tất cả'},{id:'expense',name:'Khoản chi'},{id:'income',name:'Khoản thu'}],displayed.type)}
    ${select('Ví','search-wallet',[{id:'',name:'Tất cả ví'},...state.wallets],displayed.wallet)}</div>
    ${displayed.category ? `<button type="button" class="text-button" data-action="clear-category">${esc(findCategory(state,displayed.category)?.name)} · Bỏ lọc ${icon('close',15)}</button>` : ''}
    <div id="search-results"></div>
  </div>`);
  paintSearch();
  if (!overrides && !redraw) $('#query',sheet).focus();
}
function paintSearch() {
  $('#search-results',sheet).innerHTML = searchResults(state,{...searchFilters,search:searchFilters.query});
}
function walletForm(id) {
  const item = findWallet(state,id) || {name:'',emoji:'💵',opening:0};
  showSheet(id ? 'Chỉnh ví' : 'Thêm ví',form('wallet',
    input('Tên ví','name',item.name,'required maxlength="45" autocomplete="off"') +
    emojiPicker(item.emoji) + input('Số dư ban đầu','opening',item.opening,'inputmode="text" maxlength="20"'),
    'Lưu ví','data-id="'+esc(id || '')+'"') + (id ? deleteButton('wallet-delete',id,'Xóa ví') : ''));
}
function emojiPicker(value) {
  const items = [...new Set([value,...stickers])].filter(Boolean).map(emoji=>({id:emoji,name:emoji}));
  return select('Sticker','emoji',items,value);
}
function transferForm(id) {
  const old = (state.transfers || []).find(item=>item.id === id);
  const item = old || {from:state.wallets[0]?.id,to:state.wallets[1]?.id, amount:'',date:dateKey(),note:''};
  if (state.wallets.length < 2) {
    showSheet('Chuyển tiền giữa ví','<p>Cần ít nhất hai ví để chuyển tiền.</p><button type="button" class="primary-button" data-action="wallet-edit">Thêm ví</button>');
    return;
  }
  showSheet(id ? 'Sửa lần chuyển' : 'Chuyển tiền giữa ví', form('transfer',`
    <div class="form-grid">${select('Từ ví','from',state.wallets,item.from)}${select('Đến ví','to',state.wallets,item.to)}</div>
    ${moneyInput('Số tiền','amount',item.amount)}${input('Ngày','date',item.date,'type="date" required')}
    ${input('Nội dung','note',item.note,'maxlength="240"')}`,'Lưu lần chuyển','data-id="'+esc(id || '')+'"') +
    (id ? deleteButton('transfer-delete',id,'Xóa lần chuyển') : ''));
}
function budgetForm(id, categoryOnly) {
  const item = state.budgets.find(item=>item.id === id) ||
    {month:ui.month,categoryId:categoryOnly ? state.categories.find(item=>item.type === 'expense')?.id : '',amount:''};
  showSheet(id ? 'Chỉnh ngân sách' : 'Đặt ngân sách',form('budget',`
    ${input('Tháng','month',item.month,'type="month" required')}
    ${select('Áp dụng cho','categoryId',[{id:'',name:'Tổng chi tháng'},...state.categories.filter(item=>item.type === 'expense')],item.categoryId)}
    ${moneyInput('Hạn mức','amount',item.amount)}`,'Lưu ngân sách','data-id="'+esc(id || '')+'"') +
    (id ? deleteButton('budget-delete',id,'Xóa ngân sách') : ''));
}
function showCategories() {
  showSheet('Danh mục và sticker',`<button type="button" class="primary-button" data-action="category-edit">${icon('plus',18)} Thêm danh mục</button>
    ${['expense','income'].map(type=>`<div class="section"><div class="section-title"><h3>${type === 'expense' ? 'Khoản chi':'Khoản thu'}</h3></div>
      <div class="panel transaction-list">${state.categories.filter(item=>item.type === type).map(item=>`<button class="list-row transaction" type="button" data-action="category-edit" data-id="${esc(item.id)}">
      <span class="transaction-image">${esc(item.emoji)}</span><span class="row-copy"><strong>${esc(item.name)}</strong></span>${icon('next',16)}</button>`).join('')}</div></div>`).join('')}`);
}
function categoryForm(id) {
  const item = findCategory(state,id) || {name:'',emoji:'✨',type:'expense',color:'#a89bf7'};
  showSheet(id ? 'Chỉnh danh mục' : 'Thêm danh mục',form('category',
    input('Tên danh mục','name',item.name,'required maxlength="40"') + emojiPicker(item.emoji) +
    select('Loại','type',[{id:'expense',name:'Khoản chi'},{id:'income',name:'Khoản thu'}],item.type) +
    input('Màu báo cáo','color',item.color,'type="color"'), 'Lưu danh mục','data-id="'+esc(id || '')+'"') +
    (id ? deleteButton('category-delete',id,'Xóa danh mục') : ''));
}
function showTheme() {
  showSheet('Giao diện',`<div class="theme-list">${[['dark','Tối'],['light','Sáng'],['plum','Tím']].map(([id,label])=>
    `<button type="button" class="soft-button" data-action="set-theme" data-id="${id}" aria-pressed="${state.settings.theme === id}"><i class="theme-swatch ${id}"></i>${label}${state.settings.theme === id ? icon('check',19) : ''}</button>`).join('')}</div>`);
}
function showInstall() {
  showSheet('Cài trên iPhone',`<ol class="install-steps"><li>Mở link này trong <strong>Safari</strong>.</li><li>Chạm <strong>Chia sẻ</strong> ${icon('share',17)} rồi chọn <strong>Thêm vào MH chính</strong>.</li><li>Nếu thấy tùy chọn <strong>Mở dưới dạng ứng dụng web</strong>, bật lên rồi chạm <strong>Thêm</strong>.</li><li>Mở biểu tượng <strong>Sổ Tiêu</strong> để bắt đầu ghi chép.</li></ol><p class="muted">Mở app khi có mạng lần đầu để tải dữ liệu cần cho chế độ ngoại tuyến.</p>`);
}
function confirmAction(title,message,action,id = '') {
  showSheet(title,`<p>${esc(message)}</p><div class="capture-grid"><button type="button" class="soft-button" data-action="close">Hủy</button>
    <button type="button" class="danger-button filled" data-action="${action}" data-id="${esc(id)}">Xác nhận</button></div>${formError}`);
}

function put(list,item) {
  const index = list.findIndex(previous=>previous.id === item.id);
  if (index === -1) list.push(item);
  else list[index] = item;
}
function requiredText(data,key,max,label) {
  const text = String(data.get(key) || '').trim();
  if (!text || text.length > max) throw new Error('Nhập ' + label + ' hợp lệ.');
  return text;
}
function dateFrom(data) {
  const date = String(data.get('date') || '');
  if (!validDate(date)) throw new Error('Chọn ngày giao dịch hợp lệ.');
  return date;
}
async function submit(event) {
  const target = event.target;
  if (!(target instanceof HTMLFormElement) || (!target.dataset.form && !target.matches('.finance-form'))) return;
  event.preventDefault();
  const data = new FormData(target);
  const id = target.dataset.id || '';
  try {
    switch (target.dataset.form) {
      case 'entry': {
        syncDraft();
        const previousDraft = draft;
        const amount = parseMoney(data.get('amount'));
        const date = dateFrom(data);
        const time = String(data.get('time') || '');
        if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Chọn giờ hợp lệ.');
        await commit(current => {
          const previous = current.entries.find(item=>item.id === previousDraft.id);
          if (previousDraft.id && !previous) throw new Error('Giao dịch đã bị xóa.');
          if (!findWallet(current,previousDraft.walletId) ||
              findCategory(current,previousDraft.categoryId)?.type !== previousDraft.type) throw new Error('Ví hoặc danh mục đã thay đổi.');
          put(current.entries,{
            ...previous,id:previous?.id || uid(),type:previousDraft.type,amount,date,time,
            note:previousDraft.note.trim(),walletId:previousDraft.walletId,categoryId:previousDraft.categoryId,
            image:safeImage(previousDraft.image),tripId:previousDraft.tripId || '',created:previous?.created || Date.now()
          });
        },'Đã lưu giao dịch');
        break;
      }
      case 'wallet': {
        const name = requiredText(data,'name',45,'tên ví');
        const opening = parseMoney(data.get('opening'),{empty:true,negative:true});
        await commit(current=>{
          if (current.wallets.some(item=>item.id !== id && item.name.toLowerCase() === name.toLowerCase())) throw new Error('Tên ví đã tồn tại.');
          put(current.wallets,{id:id || uid(),name,opening,emoji:String(data.get('emoji'))});
        },'Đã lưu ví');
        break;
      }
      case 'transfer': {
        const from = String(data.get('from'));
        const to = String(data.get('to'));
        const date = dateFrom(data);
        const amount = parseMoney(data.get('amount'));
        if (from === to) throw new Error('Chọn hai ví khác nhau.');
        await commit(current=>{
          if (!findWallet(current,from) || !findWallet(current,to)) throw new Error('Không tìm thấy ví.');
          current.transfers ||= [];
          put(current.transfers,{id:id || uid(),from,to,date,amount,note:String(data.get('note')).trim()});
        },'Đã lưu lần chuyển');
        break;
      }
      case 'budget': {
        const month = String(data.get('month'));
        const categoryId = String(data.get('categoryId'));
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Chọn tháng hợp lệ.');
        const amount = parseMoney(data.get('amount'));
        await commit(current=>{
          if (categoryId && findCategory(current,categoryId)?.type !== 'expense') throw new Error('Danh mục đã thay đổi.');
          if (current.budgets.some(item=>item.id !== id && item.month === month && item.categoryId === categoryId)) throw new Error('Tháng này đã có hạn mức. Hãy chỉnh hạn mức hiện tại.');
          put(current.budgets,{id:id || uid(),month,categoryId,amount});
        },'Đã lưu ngân sách');
        break;
      }
      case 'category': {
        const name = requiredText(data,'name',40,'tên danh mục');
        const type = String(data.get('type'));
        const saved = await commit(current=>{
          const old = findCategory(current,id);
          if (old?.type !== type && id && categoryInUse(current,id)) throw new Error('Danh mục đang được sử dụng.');
          if (old?.type !== type && old && current.categories.filter(item=>item.type === old.type).length <= 1) throw new Error('Mỗi loại cần ít nhất một danh mục.');
          if (current.categories.some(item=>item.id !== id && item.type === type && item.name.toLowerCase() === name.toLowerCase())) throw new Error('Tên danh mục đã tồn tại.');
          put(current.categories,{id:id || uid(),name,type,emoji:String(data.get('emoji')),color:String(data.get('color'))});
        },'Đã lưu danh mục',{close:false});
        if (saved) showCategories();
        break;
      }
      case 'ocr-text': {
        const raw = requiredText(data,'text',15000,'nội dung biên lai');
        const {parseReceipt} = await import('./ocr.js');
        applyReceipt(parseReceipt(raw));
        renderEntry();
        break;
      }
      default: {
        await commit(current=>{
          updateFinanceTool(target.dataset.tool,data,current);
          applyDueRecurring(current);
        },'Đã lưu',{close:false});
      }
    }
  } catch (error) {
    showError(error);
  }
}
function categoryInUse(current,id) {
  return current.entries.some(item=>item.categoryId === id) || current.budgets.some(item=>item.categoryId === id) ||
    (current.extras.recurring || []).some(item=>item.categoryId === id);
}
async function exportExcel() {
  const {buildWorkbook} = await import('./xlsx.js');
  const rows = [['Ngày','Giờ','Loại','Danh mục','Ví','Nội dung','Số tiền (VND)','Ví nhận']];
  for (const item of filteredEntries(state)) rows.push([
    item.date,item.time || '',item.type === 'income' ? 'Thu' : 'Chi',findCategory(state,item.categoryId)?.name || '',
    findWallet(state,item.walletId)?.name || '',item.note,item.type === 'income' ? item.amount : -item.amount,''
  ]);
  for (const item of state.transfers || []) rows.push([
    item.date,'','Chuyển nội bộ','',findWallet(state,item.from)?.name || '',item.note,item.amount,findWallet(state,item.to)?.name || ''
  ]);
  download(buildWorkbook(rows),`so-tieu-${dateKey()}.xlsx`,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
async function shareEntry(id) {
  const item = state.entries.find(entry=>entry.id === id);
  if (!item) return;
  const text = `${titleOf(state,item)} · ${item.type === 'income' ? '+' : '−'}${money(item.amount)} · ${longDate(item.date)} · ${findWallet(state,item.walletId)?.name || ''}`;
  if (navigator.share) {
    try { await navigator.share({title:'Sổ Tiêu',text}); } catch(error) { if (error.name !== 'AbortError') throw error; }
  } else if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    notify('Đã sao chép giao dịch');
  } else showSheet('Chia sẻ giao dịch',`<textarea class="share-copy" readonly>${esc(text)}</textarea>`);
}
function goPeriod(direction,unit) {
  if (unit === 'day') setDay(shiftDay(ui.day,direction));
  else {
    const month = shiftMonth(ui.month,direction);
    const last = Number(shiftDay(shiftMonth(month,1)+'-01',-1).slice(-2));
    const day = String(Math.min(last,Number(ui.day.slice(-2)))).padStart(2,'0');
    setDay(month+'-'+day);
  }
  render();
}
async function actions(event) {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled || !state) return;
  const {action,id,view,date,value,direction,unit,category,tool} = target.dataset;
  try {
    switch (action) {
      case 'view': navigate(view); break;
      case 'tool': navigate('settings',id); break;
      case 'home-mode': ui.homeMode = value; render(); break;
      case 'period': goPeriod(Number(direction),unit); break;
      case 'pick-day': setDay(date); ui.homeMode = 'day'; navigate('home'); break;
      case 'calendar-day': setDay(date); render(); break;
      case 'wallet-filter': ui.wallet = id; render(); break;
      case 'search': showSearch(); break;
      case 'category-report': showSearch({category:id,month:ui.month,type:'expense'}); break;
      case 'clear-category': searchFilters.category = ''; showSearch(null,true); break;
      case 'new': startEntry({date:date || (ui.view === 'calendar' ? ui.day : '')}); break;
      case 'scan': startEntry({scan:true}); break;
      case 'entry-manual': renderEntry(); break;
      case 'entry-edit': startEntry({id}); break;
      case 'entry-type': {
        syncDraft();
        draft.type = value;
        const next = state.categories.find(item=>item.type === value);
        if (findCategory(state,draft.categoryId)?.type !== value) draft.categoryId = next?.id;
        renderEntry();
        break;
      }
      case 'gallery': showGallery(); break;
      case 'detail': entryDetail(id,target.dataset.gallery); break;
      case 'entry-delete': confirmAction('Xóa giao dịch?', 'Giao dịch và ảnh đính kèm sẽ bị xóa khỏi sổ.', 'entry-delete-now', id); break;
      case 'entry-delete-now': await commit(current=>{current.entries = current.entries.filter(item=>item.id !== id);},'Đã xóa giao dịch'); break;
      case 'camera': $('#pick-camera',sheet).click(); break;
      case 'album': $('#pick-album',sheet).click(); break;
      case 'ocr-run': await readPhoto(); break;
      case 'ocr-text': showSheet('Dán chữ từ biên lai',form('ocr-text','<label class="field"><span>Sao chép chữ từ Live Text trong Ảnh, rồi dán vào đây.</span><textarea name="text" rows="6" required maxlength="15000"></textarea></label>','Đọc nội dung')); break;
      case 'remove-image': syncDraft(); ++scanOperation; Object.assign(draft,{image:'',status:'',scanning:false}); renderEntry(); break;
      case 'close': closeSheet(); break;
      case 'wallet-edit': walletForm(id); break;
      case 'wallet-delete': confirmAction('Xóa ví?', 'Có thể xóa ví khi ví chưa được dùng trong sổ.', 'wallet-delete-now', id); break;
      case 'wallet-delete-now': {
        const deleted = await commit(current=>{
          if (current.wallets.length <= 1) throw new Error('Cần giữ ít nhất một ví.');
          if (current.entries.some(item=>item.walletId === id) || (current.transfers || []).some(item=>item.from === id || item.to === id) ||
              (current.extras.recurring || []).some(item=>item.walletId === id)) throw new Error('Ví còn giao dịch hoặc lịch định kỳ.');
          current.wallets = current.wallets.filter(item=>item.id !== id);
        },'Đã xóa ví');
        if (deleted && ui.wallet === id) {ui.wallet = ''; render();}
        break;
      }
      case 'transfer': transferForm(id); break;
      case 'transfer-delete': confirmAction('Xóa lần chuyển?', 'Số dư hai ví sẽ được cập nhật lại.', 'transfer-delete-now', id); break;
      case 'transfer-delete-now': await commit(current=>{current.transfers = (current.transfers || []).filter(item=>item.id !== id);},'Đã xóa lần chuyển'); break;
      case 'budget-edit': budgetForm(id,category === 'true'); break;
      case 'budget-delete': confirmAction('Xóa ngân sách?', 'Hạn mức này sẽ bị xóa.', 'budget-delete-now', id); break;
      case 'budget-delete-now': await commit(current=>{current.budgets = current.budgets.filter(item=>item.id !== id);},'Đã xóa ngân sách'); break;
      case 'categories': showCategories(); break;
      case 'category-edit': categoryForm(id); break;
      case 'category-delete': confirmAction('Xóa danh mục?', 'Có thể xóa danh mục khi danh mục chưa được dùng trong sổ.', 'category-delete-now', id); break;
      case 'category-delete-now': {
        const deleted = await commit(current=>{
          if (categoryInUse(current,id)) throw new Error('Danh mục đang được sử dụng.');
          const item = findCategory(current,id);
          if (item && current.categories.filter(category=>category.type === item.type).length <= 1) throw new Error('Mỗi loại cần ít nhất một danh mục.');
          current.categories = current.categories.filter(item=>item.id !== id);
        },'Đã xóa danh mục',{close:false});
        if (deleted) showCategories();
        break;
      }
      case 'theme': showTheme(); break;
      case 'set-theme': await commit(current=>{current.settings.theme = id;},'Đã đổi giao diện'); break;
      case 'install': showInstall(); break;
      case 'account': openAccount(); break;
      case 'share': await shareEntry(id); break;
      case 'export': await exportExcel(); break;
      case 'backup':
        download(JSON.stringify({app:'so-tieu',exportedAt:new Date().toISOString(),state}),`so-tieu-${dateKey()}.json`,'application/json');
        break;
      case 'restore':
        showSheet('Khôi phục sổ',`<p>Khôi phục sẽ thay dữ liệu hiện tại bằng nội dung trong tệp sao lưu.</p>
        <label class="file-button primary-button">${icon('box',18)} Chọn tệp sao lưu<input id="restore-file" type="file" accept=".json,application/json"></label>${formError}`);
        break;
      case 'finance-delete': {
        if (tool !== 'trip-link' && !window.confirm('Xóa mục này?')) break;
        await commit(current=>{deleteFinanceItem(tool,id,current);},tool === 'trip-link' ? 'Đã bỏ liên kết' : 'Đã xóa',{close:false});
        break;
      }
      case 'demo': {
        const {addDemo} = await import('./demo.js');
        await commit(current=>{addDemo(current);},'Đã thêm giao dịch mẫu',{close:false});
        break;
      }
      case 'remove-demo':
        await commit(current=>{current.entries = current.entries.filter(item=>!item.demo); current.settings.demoInserted = false;},'Đã xóa dữ liệu mẫu',{close:false});
        break;
    }
  } catch(error) {
    showError(error);
  }
}
document.addEventListener('click',actions);
document.addEventListener('submit',submit);
document.addEventListener('input',event=>{
  if (event.target.id === 'query') {searchFilters.query=event.target.value; paintSearch();}
});
document.addEventListener('change',async event=>{
  const target = event.target;
  if (target.name === 'search-type' || target.name === 'search-wallet') {
    searchFilters[target.name.slice(7)] = target.value;
    paintSearch();
  }
  if (target.id === 'pick-camera' || target.id === 'pick-album') {
    if (!target.files[0] || !draft) return;
    const current = draft;
    const capture = !sheet.querySelector('[data-form="entry"]');
    syncDraft();
    try {
      const image = await compactImage(target.files[0]);
      if (draft !== current) return;
      current.image = image;
      renderEntry();
      if (capture) await readPhoto();
    } catch (error) {
      showError(error);
    }
  }
  if (target.id === 'restore-file' && target.files[0]) {
    try {
      if (target.files[0].size > 350 * 1024 * 1024) throw new Error('Tệp sao lưu lớn hơn 350 MB.');
      const restored = validateBackup(JSON.parse(await target.files[0].text()));
      validateFinanceExtras(restored.extras);
      applyDueRecurring(restored);
      if (await commit(()=>restored,'Đã khôi phục sổ')) { ui.wallet = ''; render(); }
    } catch(error) {
      showError(error instanceof SyntaxError ? new Error('Tệp sao lưu không đọc được.') : error);
    } finally {
      target.value = '';
    }
  }
});
sheet.addEventListener('cancel',event=>{event.preventDefault(); closeSheet();});
sheet.addEventListener('click',event=>{if (event.target === sheet) closeSheet();});
async function catchUp() {
  if (busy || !state) return;
  busy = true;
  try {
    let generated = 0;
    state = await accessState(current=>{generated = applyDueRecurring(current);});
    if (!sheet.open) render();
    if (generated) notify(`Đã ghi ${generated} giao dịch định kỳ`);
  } catch (error) {showError(error);}
  finally {busy = false;}
}
document.addEventListener('visibilitychange',()=>{if (!document.hidden) catchUp();});
try {
  const account = await accountGate(screen);
  if (account.enter) {
    useAccountLedger(account.profile?.id);
    ui.account = account.profile;
    state = await accessState(current=>{applyDueRecurring(current);});
    render();
    const entry = new URL(location.href).searchParams.get('open');
    if (entry === 'new' || entry === 'scan') startEntry({scan:entry === 'scan'});
  } else {
    $('#top').hidden = true;
    $('#nav').hidden = true;
  }
} catch(error) {
  screen.innerHTML = '<div class="panel empty"><strong>Không mở được sổ. Hãy kiểm tra quyền lưu dữ liệu của Safari.</strong></div>';
  showError(error);
}
if (isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Sổ Tiêu: service worker',error));
}
