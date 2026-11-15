import { asDate as parseDate, dateKey as localDate, esc as escape, money, uid as id, validDate } from './data.js';

const TOOLS = [
  { id: 'split', label: 'Chia hóa đơn', description: 'Tính phần tiền từng người và lưu lại.', icon: '🧾' },
  { id: 'savings', label: 'Sổ tiết kiệm', description: 'Đặt mục tiêu và theo dõi số tiền đã dành dụm.', icon: '🐷' },
  { id: 'debts', label: 'Vay và cho vay', description: 'Theo dõi số tiền còn nợ và các lần trả.', icon: '🤝' },
  { id: 'recurring', label: 'Giao dịch định kỳ', description: 'Ghi thu chi tự động theo lịch.', icon: '🔁' },
  { id: 'trips', label: 'Chuyến đi và sự kiện', description: 'Nhóm các khoản thu chi của một dịp.', icon: '🧳' },
  { id: 'investments', label: 'Danh mục đầu tư', description: 'Theo dõi giá vốn và giá trị cập nhật thủ công.', icon: '📈' },
];

const DECIMAL = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 8 });
const CADENCES = { daily: 'Hằng ngày', weekly: 'Hằng tuần', monthly: 'Hằng tháng', yearly: 'Hằng năm' };
const ASSETS = { stock: 'Cổ phiếu / quỹ', gold: 'Vàng', crypto: 'Tiền mã hóa', other: 'Khác' };

export function financeTools() {
  return TOOLS.map(tool => ({ ...tool }));
}

function displayDate(value) {
  return validDate(value) ? parseDate(value).toLocaleDateString('vi-VN') : '';
}

function list(state, key) {
  return Array.isArray(state.extras?.[key]) ? state.extras[key] : [];
}

function mutableList(state, key) {
  state.extras ??= {};
  if (!Array.isArray(state.extras[key])) state.extras[key] = [];
  return state.extras[key];
}

function itemFor(state, key, itemId) {
  const item = list(state, key).find(record => record.id === itemId);
  if (!item) throw new Error('Mục này không còn tồn tại.');
  return item;
}

function formValue(form, name) {
  return String(form.get(name) ?? '').trim();
}

function labelValue(form, name = 'name') {
  const value = formValue(form, name);
  if (!value || value.length > 120) throw new Error('Nhập tên từ 1 đến 120 ký tự.');
  return value;
}

function moneyValue(value, label = 'Số tiền', allowZero = false) {
  const compact = value.replace(/\s/g, '').replace(/[₫đ]$/i, '');
  const grouped = /^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/;
  const digits = grouped.test(compact) ? compact.replace(/[.,]/g, '') : compact;
  const amount = /^\d+$/.test(digits) ? Number(digits) : NaN;
  if (!isAmount(amount, allowZero)) {
    throw new Error(`${label} phải là số nguyên ${allowZero ? 'không âm' : 'lớn hơn 0'} và tối đa 999.999.999.999 ₫.`);
  }
  return amount;
}

function isAmount(amount, allowZero = false) {
  return Number.isSafeInteger(amount) && amount >= (allowZero ? 0 : 1) && amount <= 999_999_999_999;
}

function quantityValue(value) {
  const normalized = value.replace(',', '.');
  const quantity = /^\d+(?:\.\d{1,8})?$/.test(normalized) ? Number(normalized) : NaN;
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000) {
    throw new Error('Số lượng phải lớn hơn 0, tối đa 1.000.000.000 và có tối đa 8 chữ số thập phân.');
  }
  return quantity;
}

function chosenDate(form, name, optional = false) {
  const value = formValue(form, name);
  if (!value && optional) return '';
  if (!validDate(value)) throw new Error('Vui lòng chọn ngày hợp lệ.');
  return value;
}

function recurringDate(value) {
  return validDate(value) && value >= '2000-01-01' && value <= '2099-12-31';
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function deletedButton(tool, itemId, label = 'Xóa') {
  return `<button type="button" class="text-button finance-delete" data-action="finance-delete" data-tool="${escape(tool)}" data-id="${escape(itemId)}">${escape(label)}</button>`;
}

function field(label, control) {
  return `<label class="field"><span>${escape(label)}</span>${control}</label>`;
}

function textField(label, key, placeholder, value = '', required = true) {
  return field(label, `<input name="${key}" maxlength="120" placeholder="${escape(placeholder)}" value="${escape(value)}"${required ? ' required' : ''}>`);
}

function moneyField(label, key = 'amount', value = '') {
  return field(label, `<input name="${key}" inputmode="numeric" maxlength="25" placeholder="0 ₫" value="${escape(value)}" required>`);
}

function dateField(label, key, value = '', required = false) {
  return field(label, `<input type="date" name="${key}" value="${escape(value)}"${required ? ' required' : ''}>`);
}

function selectField(label, key, choices, selected) {
  const options = choices.map(([value, name]) => {
    return `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(name)}</option>`;
  }).join('');
  return field(label, `<select name="${key}" required>${options}</select>`);
}

function submit(label) {
  return `<button type="submit" class="primary-button">${escape(label)}</button>`;
}

function form(tool, kind, fields, button, itemId = '') {
  return `<form class="finance-form" data-tool="${escape(tool)}">
    <input type="hidden" name="kind" value="${escape(kind)}">
    ${itemId ? `<input type="hidden" name="id" value="${escape(itemId)}">` : ''}
    <div class="form-grid">${fields}</div>
    ${submit(button)}
  </form>`;
}

function panel(title, content, extra = '') {
  return `<section class="panel finance-panel">${title ? `<h3 class="section-title">${escape(title)}</h3>` : ''}${content}${extra}</section>`;
}

function itemHeading(title, subtitle, amount) {
  return `<div class="list-row finance-row">
    <div><strong>${escape(title)}</strong>${subtitle ? `<div class="muted">${escape(subtitle)}</div>` : ''}</div>
    <strong class="amount">${escape(amount)}</strong>
  </div>`;
}

function empty(text) {
  return `<p class="muted finance-empty">${escape(text)}</p>`;
}

function renderSplit(state) {
  const fields = [
    textField('Tên hóa đơn', 'name', 'Ví dụ: Ăn tối'),
    moneyField('Tổng hóa đơn'),
    field('Người tham gia', '<textarea name="people" rows="4" maxlength="2000" required placeholder="An&#10;Bình&#10;Chi"></textarea>'),
    '<p class="muted">Mỗi người một dòng để chia đều. Để chia theo số tiền riêng, nhập theo dạng “An | 120000” cho từng người.</p>',
    textField('Người ứng trước (tùy chọn)', 'payer', 'Nhập đúng tên trong danh sách', '', false),
  ].join('');
  const history = [...list(state, 'split')].reverse().map(item => {
    const rows = item.shares.map(share => itemHeading(share.name, share.name === item.payer ? 'Đã ứng tiền' : '', money(share.amount))).join('');
    const subtitle = item.payer ? `${item.payer} cần nhận ${money(item.total - item.shares.find(share => share.name === item.payer).amount)}` : '';
    return panel('', itemHeading(item.name, subtitle, money(item.total)) + rows, deletedButton('split', item.id));
  }).join('');
  return panel('Tính phần tiền', form('split', 'create', fields, 'Tính và lưu')) + (history || empty('Chưa có hóa đơn đã chia.'));
}

function saveSplit(formData, state) {
  const total = moneyValue(formValue(formData, 'amount'), 'Tổng hóa đơn');
  const lines = formValue(formData, 'people').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 40) throw new Error('Nhập từ 2 đến 40 người, mỗi người một dòng.');
  const custom = lines.some(line => line.includes('|'));
  const shares = lines.map((line, index) => {
    const [rawName, rawAmount, ...extra] = line.split('|').map(part => part.trim());
    if (!rawName || rawName.length > 120 || extra.length || (custom && rawAmount === undefined)) {
      throw new Error('Kiểm tra tên từng người và số tiền riêng nếu chia theo số tiền.');
    }
    const amount = custom ? moneyValue(rawAmount, 'Phần tiền', true) : Math.floor(total / lines.length) + (index < total % lines.length ? 1 : 0);
    return { name: rawName, amount };
  });
  const normalizedNames = shares.map(share => share.name.toLocaleLowerCase('vi-VN'));
  if (new Set(normalizedNames).size !== shares.length) throw new Error('Tên người tham gia phải khác nhau.');
  if (sum(shares.map(share => share.amount)) !== total) throw new Error('Tổng các phần tiền phải bằng tổng hóa đơn.');
  const payerText = formValue(formData, 'payer');
  const payer = payerText ? shares[normalizedNames.indexOf(payerText.toLocaleLowerCase('vi-VN'))]?.name : '';
  if (payerText && !payer) throw new Error('Người ứng trước phải có trong danh sách tham gia.');
  mutableList(state, 'split').push({ id: id(), name: labelValue(formData), total, shares, payer });
}

function movementHistory(movements, emptyLabel) {
  if (!movements.length) return empty(emptyLabel);
  return [...movements].reverse().map(movement => itemHeading(movement.note || 'Ghi nhận', displayDate(movement.date), money(movement.amount))).join('');
}

function movementFields(label, limit) {
  return moneyField(label) +
    dateField('Ngày', 'date', localDate(), true) +
    textField('Ghi chú (tùy chọn)', 'note', limit, '', false);
}

function renderSavings(state) {
  const create = textField('Tên mục tiêu', 'name', 'Ví dụ: Quỹ đi chơi') + moneyField('Số tiền mục tiêu', 'target') +
    dateField('Ngày dự kiến (tùy chọn)', 'due');
  const goals = list(state, 'savings').map(goal => {
    const value = sum(goal.deposits.map(item => item.amount));
    const subtitle = `${money(value)} đã dành dụm${goal.due ? ` · Đến ${displayDate(goal.due)}` : ''}`;
    const progress = `<progress class="finance-progress" max="${escape(goal.target)}" value="${escape(value)}" aria-label="Tiến độ tiết kiệm"></progress>`;
    const activity = `<details class="finance-details"><summary>Lịch sử tiết kiệm</summary>${movementHistory(goal.deposits, 'Chưa có khoản tiết kiệm.')}</details>`;
    return panel('', itemHeading(goal.name, subtitle, money(goal.target)) + progress +
      form('savings', 'deposit', movementFields('Số tiền bỏ vào', 'Ví dụ: Trích lương'), 'Thêm vào sổ', goal.id) +
      activity, deletedButton('savings', goal.id, 'Xóa mục tiêu'));
  }).join('');
  return panel('Mục tiêu mới', form('savings', 'create', create, 'Tạo mục tiêu')) + (goals || empty('Chưa có mục tiêu tiết kiệm.'));
}

function saveSavings(formData, state) {
  if (formValue(formData, 'kind') === 'deposit') {
    const goal = itemFor(state, 'savings', formValue(formData, 'id'));
    const deposit = {
      amount: moneyValue(formValue(formData, 'amount')),
      date: chosenDate(formData, 'date'),
      note: formValue(formData, 'note').slice(0, 120)
    };
    goal.deposits.push(deposit);
    return;
  }
  const goal = {
    id: id(),
    name: labelValue(formData),
    target: moneyValue(formValue(formData, 'target')),
    due: chosenDate(formData, 'due', true),
    deposits: []
  };
  mutableList(state, 'savings').push(goal);
}

function renderDebts(state) {
  const directions = [['lent', 'Người khác nợ mình'], ['borrowed', 'Mình nợ người khác']];
  const create = textField('Tên người hoặc khoản nợ', 'name', 'Ví dụ: An') + selectField('Loại khoản nợ', 'direction', directions) +
    moneyField('Số tiền ban đầu') + dateField('Ngày hẹn trả (tùy chọn)', 'due');
  const items = list(state, 'debts').map(debt => {
    const balance = debt.amount - sum(debt.payments.map(payment => payment.amount));
    const subtitle = `${debt.direction === 'lent' ? 'Đã cho vay' : 'Đã đi vay'} ${money(debt.amount)}${debt.due ? ` · Hẹn ${displayDate(debt.due)}` : ''}`;
    const activity = `<details class="finance-details"><summary>Lịch sử trả nợ</summary>${movementHistory(debt.payments, 'Chưa có lần trả nợ.')}</details>`;
    const payment = balance > 0 ? form('debts', 'repay', movementFields('Số tiền trả', 'Ví dụ: Trả đợt 1'), 'Ghi trả nợ', debt.id) : empty('Đã trả đủ.');
    return panel('', itemHeading(debt.name, subtitle, money(balance)) + payment + activity, deletedButton('debts', debt.id, 'Xóa khoản nợ'));
  }).join('');
  return panel('Khoản vay mới', form('debts', 'create', create, 'Lưu khoản vay')) + (items || empty('Chưa có khoản vay.'));
}

function saveDebts(formData, state) {
  if (formValue(formData, 'kind') === 'repay') {
    const debt = itemFor(state, 'debts', formValue(formData, 'id'));
    const amount = moneyValue(formValue(formData, 'amount'));
    const balance = debt.amount - sum(debt.payments.map(payment => payment.amount));
    if (amount > balance) throw new Error('Số tiền trả lớn hơn số tiền còn nợ.');
    debt.payments.push({ amount, date: chosenDate(formData, 'date'), note: formValue(formData, 'note').slice(0, 120) });
    return;
  }
  const direction = formValue(formData, 'direction');
  if (!['lent', 'borrowed'].includes(direction)) throw new Error('Chọn loại khoản nợ.');
  const debt = {
    id: id(),
    name: labelValue(formData),
    direction,
    amount: moneyValue(formValue(formData, 'amount')),
    due: chosenDate(formData, 'due', true),
    payments: []
  };
  mutableList(state, 'debts').push(debt);
}

function nextOccurrence(date, cadence, original) {
  const current = parseDate(date);
  if (cadence === 'daily' || cadence === 'weekly') {
    current.setDate(current.getDate() + (cadence === 'weekly' ? 7 : 1));
    return localDate(current);
  }
  const anchor = parseDate(original);
  current.setDate(1);
  if (cadence === 'yearly') {
    current.setFullYear(current.getFullYear() + 1, anchor.getMonth(), 1);
  } else {
    current.setMonth(current.getMonth() + 1);
  }
  const followingMonth = new Date(current);
  followingMonth.setMonth(current.getMonth() + 1, 0);
  current.setDate(Math.min(anchor.getDate(), followingMonth.getDate()));
  return localDate(current);
}

function walletChoices(state) {
  return (state.wallets ?? []).map(wallet => [wallet.id, `${wallet.emoji ?? ''} ${wallet.name}`.trim()]);
}

function categoryChoices(state) {
  return (state.categories ?? [])
    .filter(category => ['expense', 'income'].includes(category.type))
    .map(category => [category.id, `${category.type === 'income' ? 'Thu' : 'Chi'} · ${category.emoji ?? ''} ${category.name}`]);
}

function renderRecurring(state) {
  const create = recurringFields(state, {});
  const hasChoices = walletChoices(state).length && categoryChoices(state).length;
  const rules = list(state, 'recurring').map(rule => {
    const status = rule.active ? `Lần tới ${displayDate(rule.nextDate)}` : 'Đang tạm dừng';
    const edit = `<details class="finance-details"><summary>Chỉnh lịch</summary>${form('recurring', 'edit', recurringFields(state, rule), 'Lưu thay đổi', rule.id)}</details>`;
    const toggle = form('recurring', 'toggle', '', rule.active ? 'Tạm dừng' : 'Tiếp tục', rule.id);
    return panel('', itemHeading(rule.name, `${CADENCES[rule.cadence]} · ${status}`, money(rule.amount)) + edit + toggle,
      deletedButton('recurring', rule.id, 'Xóa lịch'));
  }).join('');
  const newRule = hasChoices ? form('recurring', 'create', create, 'Tạo lịch') : empty('Tạo ít nhất một ví và một danh mục để đặt lịch.');
  return panel('Đặt lịch thu chi', '<p class="muted">Giao dịch đến hạn sẽ được ghi khi mở ứng dụng.</p>' + newRule) +
    (rules || empty('Chưa có lịch thu chi.'));
}

function recurringFields(state, rule) {
  return textField('Tên giao dịch', 'name', 'Ví dụ: Tiền thuê nhà', rule.name) +
    moneyField('Số tiền', 'amount', rule.amount) +
    selectField('Danh mục', 'categoryId', categoryChoices(state), rule.categoryId) +
    selectField('Ví', 'walletId', walletChoices(state), rule.walletId) +
    selectField('Lặp lại', 'cadence', Object.entries(CADENCES), rule.cadence || 'monthly') +
    dateField(rule.id ? 'Kỳ tiếp theo' : 'Ngày bắt đầu', 'startDate', rule.nextDate || localDate(), true);
}

function saveRecurring(formData, state) {
  const kind = formValue(formData, 'kind');
  if (kind === 'toggle') {
    const rule = itemFor(state, 'recurring', formValue(formData, 'id'));
    rule.active = !rule.active;
    const today = localDate();
    if (rule.active && validDate(rule.nextDate) && rule.nextDate < today) {
      let cursor = rule.nextDate;
      while (cursor < today) cursor = nextOccurrence(cursor, rule.cadence, rule.startDate);
      rule.nextDate = cursor;
    }
    return;
  }
  const cadence = formValue(formData, 'cadence');
  const categoryId = formValue(formData, 'categoryId');
  const walletId = formValue(formData, 'walletId');
  if (!Object.hasOwn(CADENCES, cadence)) throw new Error('Chọn lịch lặp hợp lệ.');
  if (!categoryChoices(state).some(([value]) => value === categoryId)) throw new Error('Chọn một danh mục hợp lệ.');
  if (!walletChoices(state).some(([value]) => value === walletId)) throw new Error('Chọn một ví hợp lệ.');
  const startDate = chosenDate(formData, 'startDate');
  if (!recurringDate(startDate)) throw new Error('Chọn ngày từ năm 2000 đến 2099.');
  const data = { name: labelValue(formData), amount: moneyValue(formValue(formData, 'amount')), categoryId, walletId, cadence };
  if (kind === 'edit') {
    const rule = itemFor(state, 'recurring', formValue(formData, 'id'));
    const resetAnchor = rule.nextDate !== startDate || rule.cadence !== cadence;
    Object.assign(rule, data, { startDate: resetAnchor ? startDate : rule.startDate, nextDate: startDate });
    return;
  }
  mutableList(state, 'recurring').push({ ...data, id: id(), startDate, nextDate: startDate, active: true });
}

export function applyDueRecurring(state, throughDate = localDate()) {
  if (!validDate(throughDate)) return 0;
  state.entries ??= [];
  const existing = new Set(state.entries.map(entry => entry.id));
  let changes = 0;
  for (const rule of list(state, 'recurring')) {
    const category = (state.categories ?? []).find(item => item.id === rule.categoryId);
    const hasWallet = (state.wallets ?? []).some(item => item.id === rule.walletId);
    if (!rule.active || !category || !hasWallet || !validDate(rule.nextDate) || !recurringDate(rule.startDate) || !Object.hasOwn(CADENCES, rule.cadence)) {
      continue;
    }
    while (rule.nextDate <= throughDate) {
      const entryId = `rule-${rule.id}-${rule.nextDate}`;
      if (!existing.has(entryId)) {
        state.entries.push({
          id: entryId,
          type: category.type,
          amount: rule.amount,
          categoryId: category.id,
          date: rule.nextDate,
          note: rule.name,
          walletId: rule.walletId,
          sourceRuleId: rule.id,
        });
        existing.add(entryId);
      }
      rule.nextDate = nextOccurrence(rule.nextDate, rule.cadence, rule.startDate);
      changes += 1;
    }
  }
  return changes;
}

function renderTrips(state) {
  const create = textField('Tên chuyến đi hoặc sự kiện', 'name', 'Ví dụ: Cuối tuần ở Đà Lạt') +
    dateField('Ngày bắt đầu', 'startDate', localDate(), true) + dateField('Ngày kết thúc (tùy chọn)', 'endDate');
  const trips = list(state, 'trips').map(trip => {
    const entries = (state.entries ?? []).filter(entry => entry.tripId === trip.id);
    const expense = sum(entries.filter(entry => entry.type === 'expense').map(entry => entry.amount));
    const income = sum(entries.filter(entry => entry.type === 'income').map(entry => entry.amount));
    const period = [displayDate(trip.startDate), displayDate(trip.endDate)].filter(Boolean).join(' – ');
    const addFields = moneyField('Số tiền') + selectField('Danh mục', 'categoryId', categoryChoices(state)) +
      selectField('Ví', 'walletId', walletChoices(state)) + dateField('Ngày giao dịch', 'date', localDate(), true) +
      textField('Ghi chú (tùy chọn)', 'note', 'Ví dụ: Ăn sáng', '', false);
    const available = (state.entries ?? []).filter(entry => !entry.tripId).slice().sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 100).map(entry => [entry.id, `${displayDate(entry.date)} · ${entry.note || 'Giao dịch'} · ${money(entry.amount)}`]);
    const linkForm = available.length ? form('trips', 'link', selectField('Giao dịch có sẵn', 'entryId', available), 'Gắn vào sự kiện', trip.id) : '';
    const add = walletChoices(state).length && categoryChoices(state).length ?
      form('trips', 'transaction', addFields, 'Ghi giao dịch', trip.id) : empty('Tạo ví và danh mục để ghi thu chi.');
    const rows = entries.map(entry => `<div class="finance-trip-entry">
      ${itemHeading(entry.note || 'Giao dịch', displayDate(entry.date), `${entry.type === 'income' ? '+' : '−'}${money(entry.amount)}`)}
      ${deletedButton('trip-link', entry.id, 'Bỏ khỏi sự kiện')}
    </div>`).join('');
    return panel('', itemHeading(trip.name, period, money(income - expense)) +
      `<p class="muted">Thu ${escape(money(income))} · Chi ${escape(money(expense))}</p>` +
      `<details class="finance-details"><summary>Thêm giao dịch</summary>${add}${linkForm}</details>` +
      (rows || empty('Chưa có giao dịch trong sự kiện.')), deletedButton('trips', trip.id, 'Xóa sự kiện'));
  }).join('');
  return panel('Sự kiện mới', form('trips', 'create', create, 'Tạo sự kiện')) + (trips || empty('Chưa có sự kiện.'));
}

function saveTrips(formData, state) {
  const kind = formValue(formData, 'kind');
  if (kind === 'link') {
    const trip = itemFor(state, 'trips', formValue(formData, 'id'));
    const entry = (state.entries ?? []).find(record => record.id === formValue(formData, 'entryId'));
    if (!entry || entry.tripId) throw new Error('Giao dịch đã thuộc một sự kiện hoặc không còn tồn tại.');
    entry.tripId = trip.id;
    return;
  }
  if (kind === 'transaction') {
    const trip = itemFor(state, 'trips', formValue(formData, 'id'));
    const category = (state.categories ?? []).find(item => item.id === formValue(formData, 'categoryId'));
    const wallet = (state.wallets ?? []).find(item => item.id === formValue(formData, 'walletId'));
    if (!category || !wallet) throw new Error('Chọn danh mục và ví hợp lệ.');
    const entry = {
      id: id(),
      type: category.type,
      amount: moneyValue(formValue(formData, 'amount')),
      categoryId: category.id,
      date: chosenDate(formData, 'date'),
      note: formValue(formData, 'note').slice(0, 120),
      walletId: wallet.id,
      tripId: trip.id,
    };
    state.entries ??= [];
    state.entries.push(entry);
    return;
  }
  const startDate = chosenDate(formData, 'startDate');
  const endDate = chosenDate(formData, 'endDate', true);
  if (endDate && endDate < startDate) throw new Error('Ngày kết thúc phải từ ngày bắt đầu trở đi.');
  const trip = { id: id(), name: labelValue(formData), startDate, endDate };
  mutableList(state, 'trips').push(trip);
}

function renderInvestments(state) {
  const fields = textField('Tên tài sản', 'name', 'Ví dụ: Vàng SJC') + selectField('Loại tài sản', 'asset', Object.entries(ASSETS)) +
    field('Số lượng', '<input name="quantity" inputmode="decimal" maxlength="25" placeholder="0" required>') +
    moneyField('Giá vốn mỗi đơn vị', 'cost') + moneyField('Giá hiện tại mỗi đơn vị', 'price');
  const positions = list(state, 'investments');
  const totalCost = sum(positions.map(item => item.quantity * item.cost));
  const totalPrice = sum(positions.map(item => item.quantity * item.price));
  const summary = positions.length ? panel('Tổng danh mục',
    itemHeading('Tổng giá vốn', '', money(totalCost)) +
    itemHeading('Giá trị hiện tại', '', money(totalPrice)) +
    itemHeading('Lãi / lỗ tạm tính', '', money(totalPrice - totalCost))) : '';
  const items = positions.map(item => {
    const quantity = DECIMAL.format(item.quantity);
    const result = money((item.price - item.cost) * item.quantity);
    const title = itemHeading(item.name, `${ASSETS[item.asset]} · ${quantity} đơn vị · Lãi/lỗ ${result}`, money(item.quantity * item.price));
    const update = `<details class="finance-details"><summary>Cập nhật giá</summary>${form('investments', 'price', moneyField('Giá hiện tại mỗi đơn vị', 'price', item.price), 'Lưu giá', item.id)}</details>`;
    return panel('', title + update, deletedButton('investments', item.id, 'Xóa tài sản'));
  }).join('');
  return summary + panel('Thêm tài sản', form('investments', 'create', fields, 'Lưu tài sản')) + (items || empty('Chưa có tài sản đầu tư.'));
}

function saveInvestments(formData, state) {
  const price = moneyValue(formValue(formData, 'price'), 'Giá hiện tại', true);
  if (formValue(formData, 'kind') === 'price') {
    const investment = itemFor(state, 'investments', formValue(formData, 'id'));
    if (investment.quantity * price > Number.MAX_SAFE_INTEGER) throw new Error('Tổng giá trị tài sản vượt giới hạn hỗ trợ.');
    investment.price = price;
    return;
  }
  const asset = formValue(formData, 'asset');
  if (!Object.hasOwn(ASSETS, asset)) throw new Error('Chọn loại tài sản hợp lệ.');
  const quantity = quantityValue(formValue(formData, 'quantity'));
  const cost = moneyValue(formValue(formData, 'cost'), 'Giá vốn', true);
  if (quantity * Math.max(cost, price) > Number.MAX_SAFE_INTEGER) throw new Error('Tổng giá trị tài sản vượt giới hạn hỗ trợ.');
  const item = { id: id(), name: labelValue(formData), asset, quantity, cost, price };
  mutableList(state, 'investments').push(item);
}

const RENDERERS = {
  split: renderSplit,
  savings: renderSavings,
  debts: renderDebts,
  recurring: renderRecurring,
  trips: renderTrips,
  investments: renderInvestments,
};

const UPDATES = {
  split: saveSplit,
  savings: saveSavings,
  debts: saveDebts,
  recurring: saveRecurring,
  trips: saveTrips,
  investments: saveInvestments,
};

function isShortText(value, optional = false) {
  return typeof value === 'string' && value.length <= 120 && (optional || !!value.trim());
}

function isMovement(movement) {
  return !!movement && isAmount(movement.amount) && validDate(movement.date) && isShortText(movement.note, true);
}

const VALIDATORS = {
  split: item => isAmount(item.total) && Array.isArray(item.shares) &&
    item.shares.length >= 2 && item.shares.length <= 40 &&
    item.shares.every(share => share && isShortText(share.name) && isAmount(share.amount, true)) &&
    sum(item.shares.map(share => share.amount)) === item.total &&
    (item.payer === '' || item.shares.some(share => share.name === item.payer)),
  savings: item => isAmount(item.target) && (item.due === '' || validDate(item.due)) &&
    Array.isArray(item.deposits) && item.deposits.every(isMovement),
  debts: item => isAmount(item.amount) && ['lent', 'borrowed'].includes(item.direction) &&
    (item.due === '' || validDate(item.due)) && Array.isArray(item.payments) && item.payments.every(isMovement) &&
    sum(item.payments.map(payment => payment.amount)) <= item.amount,
  recurring: item => isAmount(item.amount) && Object.hasOwn(CADENCES, item.cadence) &&
    isShortText(item.categoryId) && isShortText(item.walletId) && typeof item.active === 'boolean' &&
    recurringDate(item.startDate) && validDate(item.nextDate) && item.nextDate >= item.startDate,
  trips: item => validDate(item.startDate) && (item.endDate === '' || (validDate(item.endDate) && item.endDate >= item.startDate)),
  investments: item => Object.hasOwn(ASSETS, item.asset) && typeof item.quantity === 'number' &&
    Number.isFinite(item.quantity) && item.quantity > 0 && item.quantity <= 1_000_000_000 &&
    isAmount(item.cost, true) && isAmount(item.price, true) &&
    item.quantity * Math.max(item.cost, item.price) <= Number.MAX_SAFE_INTEGER,
};

export function validateFinanceExtras(extras) {
  const valid = Object.entries(VALIDATORS).every(([tool, validate]) => {
    if (!Object.hasOwn(extras, tool)) return true;
    const items = extras[tool];
    return Array.isArray(items) && items.every(item =>
      !!item && isShortText(item.id) && isShortText(item.name) && validate(item)
    ) && new Set(items.map(item => item.id)).size === items.length;
  });
  if (!valid) throw new Error('Bản sao lưu có dữ liệu công cụ tài chính không hợp lệ.');
}

export function renderFinanceTool(tool, state) {
  return Object.hasOwn(RENDERERS, tool) ? RENDERERS[tool](state) : '';
}

export function updateFinanceTool(tool, formData, state) {
  if (!Object.hasOwn(UPDATES, tool)) throw new Error('Công cụ chưa hỗ trợ.');
  UPDATES[tool](formData, state);
}

export function deleteFinanceItem(tool, itemId, state) {
  if (tool === 'trip-link') {
    const entry = (state.entries ?? []).find(record => record.id === itemId);
    if (entry) delete entry.tripId;
    return;
  }
  if (!Object.hasOwn(RENDERERS, tool) || !state.extras) return;
  state.extras[tool] = list(state, tool).filter(item => item.id !== itemId);
  if (tool === 'trips') {
    for (const entry of state.entries ?? []) {
      if (entry.tripId === itemId) delete entry.tripId;
    }
  }
}
