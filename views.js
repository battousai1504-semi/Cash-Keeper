import {esc, money, dateKey, asDate, shiftDay, shiftMonth, shortDate, longDate, monthName, titleOf,
  safeImage, findCategory, findWallet, filteredEntries, totals, total} from './data.js';
import {financeTools, renderFinanceTool} from './finance.js';

const paths = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  wallet:'<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h13a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V7m18 6h-5a2 2 0 0 0 0 4h5"/>',
  chart:'<path d="M11 3a9 9 0 1 0 10 10H11z"/><path d="M15 3v6h6a8 8 0 0 0-6-6z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m10 3-.7 2.5-2 .9L5 5.4 3 8.7l1.8 1.8v2.6L3 15l2 3.4 2.3-.7 2.1 1 .6 2.3h4l.6-2.3 2.1-1 2.3.7 2-3.4-1.8-1.9v-2.6L21 8.7l-2-3.3-2.3 1-2-.9L14 3z"/>',
  back:'<path d="m15 5-7 7 7 7"/>',
  next:'<path d="m9 5 7 7-7 7"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  upRight:'<path d="M6 18 18 6M8 6h10v10"/>',
  downLeft:'<path d="M18 6 6 18m10 0H6V8"/>',
  cam:'<path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.5"/>',
  receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6m-6 4h3"/>',
  image:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-4 3 2 3-4 6 6"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  edit:'<path d="m16 4 4 4M4 20l4-.8L21 6l-3-3L5 16l-1 4Z"/>',
  share:'<path d="M12 15V3m-4 4 4-4 4 4M6 11H4v10h16V11h-2"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7"/>',
  transfer:'<path d="M3 8h17l-4-4m4 12H3l4 4"/>',
  spark:'<path d="M12 2 9.7 9.7 2 12l7.7 2.3L12 22l2.3-7.7L22 12l-7.7-2.3z"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  box:'<path d="M4 6h16l1 4H3l1-4Zm0 4v10h16V10m-10 4h4"/>',
  bolt:'<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
};
export const icon = (name, size = 20) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.grid}</svg>`;
export const iconButton = (name,label,action, attributes = '') => `<button class="icon-button" type="button" aria-label="${label}" data-action="${action}" ${attributes}>${icon(name)}</button>`;
export const period = (label, unit) => `<div class="period"><span>${icon('calendar',17)}<strong>${esc(label)}</strong></span><div>
  ${iconButton('back','Kỳ trước','period','data-direction="-1" data-unit="'+unit+'"')}
  ${iconButton('next','Kỳ sau','period','data-direction="1" data-unit="'+unit+'"')}</div></div>`;
const tabs = [
  ['home','grid','Sổ thu chi'],['calendar','calendar','Lịch'],['new','plus','Thêm'],['wallets','wallet','Ví'],['report','chart','Ngân sách']
];
export function nav(view) {
  return tabs.map(([page,symbol,label]) => {
    const add = page === 'new';
    const current = view === page;
    return `<button type="button" class="nav-button ${current ? 'active' : ''} ${add ? 'nav-add' : ''}"
      data-action="${add ? 'new' : 'view'}" data-view="${page}" ${current ? 'aria-current="page"' : ''}
      aria-label="${add ? 'Thêm giao dịch' : label}"><span>${icon(symbol,add ? 25 : 20)}</span><small>${label}</small></button>`;
  }).join('');
}
export function top(ui) {
  return `<div class="brand"><span class="brand-mark">${icon('receipt',23)}</span><span>Sổ Tiêu</span></div>
  <div class="top-actions">${iconButton('search','Tìm giao dịch','search')}${iconButton('settings','Cài đặt và công cụ','view','data-view="settings"')}</div>`;
}
const segmented = (options, selected, action) => `<div class="segmented">${options.map(([value,label]) =>
  `<button type="button" data-action="${action}" data-value="${value}" aria-pressed="${selected === value}" class="${selected === value ? 'current' : ''}">${label}</button>`).join('')}</div>`;
export const typeTabs = selected => segmented([['expense','Khoản chi'],['income','Khoản thu']], selected, 'entry-type');

function moneyStat(label, value, type) {
  return `<div class="money-stat ${type}"><span class="stat-icon">${icon(type === 'income' ? 'downLeft' : 'upRight',15)}</span><div><span>${label}</span><strong>${money(value)}</strong></div></div>`;
}
function walletChips(state, active) {
  return `<div class="chips" aria-label="Lọc theo ví">${[{id:'',name:'Tất cả ví'},...state.wallets].map(item =>
    `<button type="button" data-action="wallet-filter" data-id="${esc(item.id)}" aria-pressed="${active === item.id}">${item.emoji ? esc(item.emoji) + ' ' : ''}${esc(item.name)}</button>`).join('')}</div>`;
}
function entryRow(state, item) {
  const category = findCategory(state, item.categoryId);
  const wallet = findWallet(state,item.walletId);
  const image = safeImage(item.image);
  return `<button type="button" class="list-row transaction" data-action="detail" data-id="${esc(item.id)}">
    <span class="transaction-image" ${category ? `style="--item-color:${categoryColor(category.color)}"` : ''}>${image ? `<img src="${image}" alt="" loading="lazy">` : esc(category?.emoji || '💸')}</span>
    <span class="row-copy"><strong>${esc(titleOf(state,item))}</strong><span>${esc(category?.name || 'Khác')}${wallet ? ' · ' + esc(wallet.name) : ''}</span></span>
    <strong class="amount ${item.type}">${item.type === 'income' ? '+' : '−'}${money(item.amount)}</strong>
  </button>`;
}
export function transactionList(state, entries, emptyText = 'Chưa có giao dịch', group = true) {
  if (!entries.length) return `<div class="empty panel"><span class="empty-icon">${icon('receipt',24)}</span><strong>${emptyText}</strong></div>`;
  if (!group) return `<div class="panel transaction-list">${entries.map(item=>entryRow(state,item)).join('')}</div>`;
  const groups = new Map();
  for (const item of entries) {
    if (!groups.has(item.date)) groups.set(item.date, []);
    groups.get(item.date).push(item);
  }
  return Array.from(groups, ([day, items]) => `<div class="transaction-group"><div class="group-heading"><strong>${day === dateKey() ? 'Hôm nay' : esc(longDate(day))}</strong>
    <span>${items.length} giao dịch</span></div><div class="panel transaction-list">${items.map(item => entryRow(state,item)).join('')}</div></div>`).join('');
}
function chart(state, ui) {
  const today = dateKey();
  const endOfMonth = shiftDay(shiftMonth(ui.month,1) + '-01', -1);
  const pivot = ui.homeMode === 'day' ? ui.day : ui.month === today.slice(0,7) ? today : endOfMonth;
  const monday = shiftDay(pivot, -((asDate(pivot).getDay() + 6) % 7));
  const days = Array.from({length:7}, (_, index) => {
    const date = shiftDay(monday,index);
    return {date, spent:total(filteredEntries(state,{day:date,wallet:ui.wallet,type:'expense'}))};
  });
  const max = Math.max(...days.map(day=>day.spent),1);
  return `<section class="section"><div class="section-title"><h2>Chi tiêu trong tuần</h2><span class="muted">${shortDate(monday)} – ${shortDate(days[6].date)}</span></div>
    <div class="panel weekly"><div class="week-bars">${days.map((day,index) =>
      `<button type="button" class="week-column ${day.date === pivot ? 'selected' : ''}" data-action="pick-day" data-date="${day.date}" aria-label="${longDate(day.date)}, chi ${money(day.spent)}">
        <span class="bar-track"><span style="--bar:${day.spent ? Math.max(12, Math.round(day.spent / max * 100)) : 4}%"></span></span>
        <small>${['T2','T3','T4','T5','T6','T7','CN'][index]}</small></button>`).join('')}</div></div></section>`;
}
export function home(state, ui) {
  const daily = ui.homeMode === 'day';
  const filter = {...(daily ? {day:ui.day} : {month:ui.month}),wallet:ui.wallet};
  const entries = filteredEntries(state,filter);
  const {income,expense} = totals(entries);
  return `<div class="page-heading"><div><h1>Sổ thu chi</h1><p>${daily && ui.day === dateKey() ? 'Hôm nay' : daily ? 'Theo ngày' : 'Tổng quan tháng'}</p></div>
    ${segmented([['day','Ngày'],['month','Tháng']],ui.homeMode,'home-mode')}</div>
  ${period(daily ? longDate(ui.day) : monthName(ui.month), daily ? 'day' : 'month')}
  <section class="overview">
    <div class="overview-main"><div><span>Chênh lệch thu chi</span><strong>${money(income-expense)}</strong></div><div class="overview-art" aria-hidden="true">${icon('wallet',42)}</div></div>
    <div class="stats-grid">${moneyStat('Khoản thu',income,'income')}${moneyStat('Khoản chi',expense,'expense')}</div>
  </section>
  <div class="quick-actions"><button type="button" class="quick-primary" data-action="scan"><span>${icon('cam',21)}</span><strong>Quét biên lai</strong>${icon('next',17)}</button>
    <button type="button" class="quick-secondary" data-action="new">${icon('edit',18)}<strong>Nhập tay</strong></button></div>
  ${chart(state,ui)}
  <section class="section ledger-section"><div class="section-title"><h2>Giao dịch</h2><button class="text-button" type="button" data-action="gallery">Ảnh giao dịch ${icon('image',16)}</button></div>
    ${walletChips(state,ui.wallet)}
    ${transactionList(state,entries)}
    ${!state.entries.length ? '<button type="button" data-action="demo" class="text-button demo-link">Xem sổ mẫu</button>' : ''}
  </section>`;
}
export function calendar(state, ui) {
  const first = ui.month + '-01';
  const offset = (asDate(first).getDay() + 6) % 7;
  const end = shiftDay(shiftMonth(ui.month,1) + '-01',-1);
  const length = Number(end.slice(-2));
  const monthEntries = filteredEntries(state,{month:ui.month,wallet:ui.wallet});
  const monthTotals = totals(monthEntries);
  const selectedDay = ui.day.startsWith(ui.month) ? ui.day : first;
  const dayItems = monthEntries.filter(item => item.date === selectedDay);
  const dayTotals = totals(dayItems);
  const cells = Array.from({length:Math.ceil((offset + length) / 7) * 7}, (_,index) => {
    const number = index - offset + 1;
    const date = shiftDay(first, number - 1);
    const active = number > 0 && number <= length;
    const items = active ? monthEntries.filter(item=>item.date === date) : [];
    const withImage = items.find(item=>safeImage(item.image));
    const emoji = findCategory(state,items[0]?.categoryId)?.emoji;
    return `<button type="button" class="calendar-cell ${active ? '' : 'outside'} ${selectedDay === date ? 'chosen' : ''}" data-action="calendar-day"
      data-date="${date}" aria-label="${longDate(date)}, ${items.length} giao dịch" aria-pressed="${selectedDay === date}">
      <span>${Number(date.slice(-2))}</span>${withImage ? `<img src="${safeImage(withImage.image)}" alt="">` : emoji ? `<span class="day-emoji">${esc(emoji)}</span>` : ''}
      ${items.length > 1 ? `<small>${items.length}</small>` : ''}</button>`;
  }).join('');
  return `<div class="page-heading"><div><h1>Lịch thu chi</h1><p>Xem giao dịch theo ngày</p></div></div>
    ${period(monthName(ui.month),'month')}
    <div class="stats-grid page-stats">${moneyStat('Khoản thu',monthTotals.income,'income')}${moneyStat('Khoản chi',monthTotals.expense,'expense')}</div>
    ${walletChips(state,ui.wallet)}
    <div class="panel calendar-panel"><div class="calendar-grid">${['T2','T3','T4','T5','T6','T7','CN'].map(day=>`<span class="weekday">${day}</span>`).join('')}${cells}</div></div>
    <section class="section"><div class="section-title"><h2>${esc(longDate(selectedDay))}</h2><button type="button" class="text-button" data-action="new" data-date="${selectedDay}">${icon('plus',16)} Thêm</button></div>
    <div class="day-summary"><span class="income">+${money(dayTotals.income)}</span><span class="expense">−${money(dayTotals.expense)}</span></div>
    ${transactionList(state,dayItems,'Chưa có giao dịch ngày này',false)}</section>`;
}
function walletBalance(state, wallet) {
  const sum = totals(state.entries.filter(item=>item.walletId === wallet.id));
  return (state.transfers || []).reduce((value,transfer) => value +
    (transfer.to === wallet.id ? transfer.amount : transfer.from === wallet.id ? -transfer.amount : 0),wallet.opening + sum.income - sum.expense);
}
export function wallets(state) {
  const transferItems = [...(state.transfers || [])].sort((a,b)=>b.date.localeCompare(a.date));
  return `<div class="page-heading"><div><h1>Ví của bạn</h1><p>Ví và tài khoản cá nhân</p></div>${iconButton('plus','Thêm ví','wallet-edit')}</div>
    <section class="overview"><div class="overview-main"><div><span>Tổng số dư</span><strong>${money(state.wallets.reduce((value,wallet)=>value+walletBalance(state,wallet),0))}</strong></div><div class="overview-art" aria-hidden="true">${icon('wallet',42)}</div></div></section>
    <div class="quick-actions"><button type="button" class="quick-primary" data-action="transfer"><span>${icon('transfer',21)}</span><strong>Chuyển tiền giữa ví</strong>${icon('next',17)}</button>
    <button type="button" class="quick-secondary" data-action="wallet-edit">${icon('plus',19)}<strong>Thêm ví</strong></button></div>
    <section class="section"><div class="section-title"><h2>Tài khoản</h2></div><div class="panel transaction-list">${state.wallets.map(wallet=>`<button type="button" class="list-row transaction" data-action="wallet-edit" data-id="${esc(wallet.id)}">
      <span class="transaction-image">${esc(wallet.emoji)}</span><span class="row-copy"><strong>${esc(wallet.name)}</strong><span>Số dư</span></span><strong class="amount">${money(walletBalance(state,wallet))}</strong></button>`).join('')}</div></section>
    <section class="section"><div class="section-title"><h2>Chuyển tiền nội bộ</h2></div>${transferItems.length ?
      `<div class="panel transaction-list">${transferItems.map(transfer=>`<button type="button" class="list-row transaction" data-action="transfer" data-id="${esc(transfer.id)}"><span class="transaction-image">${icon('transfer',18)}</span>
      <span class="row-copy"><strong>${esc(findWallet(state,transfer.from)?.name)} → ${esc(findWallet(state,transfer.to)?.name)}</strong><span>${shortDate(transfer.date)}${transfer.note ? ' · ' + esc(transfer.note) : ''}</span></span><strong class="amount">${money(transfer.amount)}</strong></button>`).join('')}</div>` :
      '<div class="panel empty"><strong>Chưa có lần chuyển nào</strong></div>'}</section>`;
}
export const categoryColor = color => /^#[a-f0-9]{6}$/i.test(color || '') ? color : '#a9a2cf';
export function report(state, ui) {
  const entries = filteredEntries(state,{month:ui.month,type:'expense'});
  const spent = total(entries);
  const budgets = state.budgets.filter(item=>item.month === ui.month);
  const main = budgets.find(item=>!item.categoryId);
  const value = main?.amount || 0;
  const delta = value - spent;
  const percent = value ? Math.round(spent/value*100) : 0;
  const now = dateKey();
  const last = shiftDay(shiftMonth(ui.month,1)+'-01',-1);
  const remainingDays = now.slice(0,7) === ui.month ? Number(last.slice(-2))-Number(now.slice(-2))+1 :
    ui.month > now.slice(0,7) ? Number(last.slice(-2)) : 0;
  const breakdown = state.categories.filter(category=>category.type === 'expense').map(category=>({...category,
    sum:total(entries.filter(entry=>entry.categoryId === category.id))
  })).filter(category=>category.sum).sort((a,b)=>b.sum-a.sum);
  const primaryColor = percent > 100 ? 'var(--rose)' : percent >= 80 ? 'var(--warning)' : 'var(--lime)';
  return `<div class="page-heading"><div><h1>Ngân sách</h1><p>Theo dõi hạn mức chi tiêu</p></div>${iconButton('plus','Thêm ngân sách','budget-edit')}</div>
  ${period(monthName(ui.month),'month')}
  <div class="panel budget-main">
    <div class="budget-head"><h2>Ngân sách tháng</h2><button type="button" class="text-button" data-action="budget-edit" data-id="${esc(main?.id || '')}">${icon('edit',15)} ${main ? 'Chỉnh sửa' : 'Đặt hạn mức'}</button></div>
    <div class="budget-visual"><div class="budget-ring" style="--progress:${Math.min(percent,100)}%;--progress-color:${primaryColor}"><div><strong>${value ? percent + '%' : '–'}</strong><span>đã chi</span></div></div>
    <div class="budget-metrics"><div><span>Đã chi</span><strong>${money(spent)}</strong></div><div><span>${value && delta < 0 ? 'Vượt hạn mức' : 'Còn lại'}</span><strong class="${delta < 0 && value ? 'expense' : 'income'}">${value ? money(Math.abs(delta)) : '—'}</strong></div></div></div>
    ${value && percent >= 80 ? `<p class="budget-warning">${percent > 100 ? 'Đã vượt ngân sách tháng.' : 'Đã dùng ít nhất 80% ngân sách tháng.'}</p>` : ''}
    <div class="budget-foot"><span>Chi được mỗi ngày<strong>${value && remainingDays ? money(Math.max(0, Math.floor(delta/remainingDays))) : '—'}</strong></span><span>Số khoản chi<strong>${entries.length}</strong></span></div>
  </div>
  <section class="section"><div class="section-title"><h2>Chi theo danh mục</h2></div>
  ${breakdown.length ? `<div class="panel breakdown">${breakdown.map(item=>`<button type="button" class="breakdown-row" data-action="category-report" data-id="${esc(item.id)}">
      <span class="transaction-image" style="--item-color:${categoryColor(item.color)}">${esc(item.emoji)}</span><span><strong>${esc(item.name)}</strong><i style="--progress:${Math.round(item.sum/spent*100)}%;--progress-color:${categoryColor(item.color)}"></i></span><strong>${money(item.sum)}</strong></button>`).join('')}</div>` : '<div class="panel empty"><strong>Chưa có khoản chi tháng này</strong></div>'}</section>
  <section class="section"><div class="section-title"><h2>Hạn mức theo danh mục</h2><button type="button" class="text-button" data-action="budget-edit" data-category="true">${icon('plus',15)} Thêm</button></div>
    ${budgets.filter(item=>item.categoryId).map(item=> {
      const category = findCategory(state,item.categoryId);
      const groupSpent = total(entries.filter(entry=>entry.categoryId === item.categoryId));
      const progress = Math.round(groupSpent/item.amount*100);
      return `<button type="button" class="panel list-row limit-row" data-action="budget-edit" data-id="${esc(item.id)}"><span class="transaction-image">${esc(category?.emoji)}</span>
        <span class="row-copy"><strong>${esc(category?.name)}</strong><span>${money(groupSpent)} / ${money(item.amount)}</span></span>
        <strong class="${progress >= 100 ? 'expense' : ''}">${progress}%</strong></button>`;
    }).join('') || '<div class="panel empty"><strong>Chưa đặt hạn mức danh mục</strong></div>'}
  </section>`;
}
const settingRow = (symbol,title,description,action,attrs = '') => `<button type="button" class="list-row setting-row" data-action="${action}" ${attrs}>
  <span class="transaction-image">${symbol}</span><span class="row-copy"><strong>${title}</strong><span>${description}</span></span>${icon('next',17)}</button>`;
export function settings(state, ui) {
  if (ui.tool) {
    const tool = financeTools().find(item=>item.id === ui.tool);
    if (tool) return `<button type="button" class="text-button back-link" data-action="view" data-view="settings">${icon('back',16)} Công cụ</button>
      <div class="page-heading"><div><h1>${esc(tool.label)}</h1><p>${esc(tool.description)}</p></div></div>
      ${renderFinanceTool(ui.tool, state)}`;
  }
  return `<div class="page-heading"><div><h1>Công cụ</h1><p>Cài đặt sổ chi tiêu</p></div></div>
    <section class="section"><div class="section-title"><h2>Sổ và giao diện</h2></div><div class="panel transaction-list">
      ${settingRow('👤',ui.account ? 'Tài khoản' : 'Đăng nhập / Tạo tài khoản',ui.account ? esc(ui.account.email) : 'Mở sổ theo tài khoản','account')}
      ${settingRow('🏷️','Danh mục và sticker','Tùy chỉnh khoản thu và khoản chi','categories')}
      ${settingRow('🎨','Giao diện','Tối, sáng và tím','theme')}
      ${settingRow('📲','Cài trên iPhone','Thêm biểu tượng vào màn hình chính','install')}
    </div></section>
    <section class="section"><div class="section-title"><h2>Công cụ tài chính</h2></div><div class="panel transaction-list">
      ${financeTools().map(tool=>settingRow(esc(tool.icon),esc(tool.label),esc(tool.description),'tool','data-id="'+esc(tool.id)+'"')).join('')}
    </div></section>
    <section class="section"><div class="section-title"><h2>Dữ liệu</h2></div><div class="panel transaction-list">
      ${settingRow('📊','Xuất Excel','Tải các giao dịch và lần chuyển ví','export')}
      ${settingRow('📦','Sao lưu','Tải dữ liệu và ảnh về máy','backup')}
      ${settingRow('📥','Khôi phục','Nhập lại bản sao lưu Sổ Tiêu','restore')}
      ${state.settings.demoInserted ? settingRow('🧹','Xóa dữ liệu mẫu','Giữ lại các giao dịch đã ghi','remove-demo') : ''}
    </div></section>`;
}
export function searchResults(state, filters) {
  return transactionList(state,filteredEntries(state,filters),'Không tìm thấy giao dịch');
}
