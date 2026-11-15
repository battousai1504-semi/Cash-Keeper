const ASSETS = new URL('./ocr-assets/', import.meta.url);
const AMOUNT_LABELS = [
  [/\b(?:tong\s+(?:cong|thanh\s+toan|hoa\s+don|tien)|thanh\s+tien|(?:so\s+)?tien\s+(?:da\s+)?(?:chuyen|thanh\s+toan)|so\s+tien\s+giao\s+dich)\b/, 100],
  [/\b(?:grand\s+total|total\s+(?:amount|paid|payment)|amount\s+(?:paid|sent|transferred)|transaction\s+amount|tai\s+khoan\s+(?:ghi\s+no|ghi\s+co))\b/, 98],
  [/\b(?:so\s+tien|can\s+thanh\s+toan|khach\s+phai\s+tra|tong\s+gia\s+tri|gia\s+tri\s+giao\s+dich|so\s+tien\s+nhan)\b/, 90],
  [/\b(?:amount|total|payment\s+amount)\b/, 85],
];
const AMOUNT_EXCLUSIONS = /\b(?:so\s+du|balance|ma\s+(?:(?:giao\s+)?dich|tham\s+chieu|xac\s+thuc|hoa\s+don|don\s+hang|qr)|reference|ref\s*\.|txn\s+id|transaction\s+(?:id|code|no)|trace\s+no|so\s+tai\s+khoan|tai\s+khoan\s+(?:nguon|nhan|gui|thu\s+huong)|account\s+(?:number|no)|stk|phi(?:\s+giao\s+dich)?|fees?|thu[eế]|vat|giam\s+gia|discount|tam\s+tinh|sub\s*total|tien\s+thua|tien\s+khach\s+dua|cash\s+(?:tendered|received)|change\s+due)\b/;
const NOTE_LABEL = /^\s*(?:noi\s+dung(?:\s+(?:chuyen\s+(?:khoan|tien)|giao\s+dich|thanh\s+toan))?|loi\s+nhan|dien\s+giai|ghi\s+chu|transaction\s+(?:details|description)|description|remark|message|memo)\b/;
const DATE_LABEL = /\b(?:ngay\s*(?:gio\s*)?(?:giao\s+dich|thanh\s+toan|lap|chuyen)|thoi\s+gian|(?:transaction|payment)\s+(?:date|time)|date\s*(?:and|&)\s*time)\b/;
const BANK_CONTEXT = /\b(?:chuyen\s+(?:khoan|tien)|ngan\s+hang|napas|bank(?:ing)?|giao\s+dich|tai\s+khoan|transfer)\b/;
const CURRENCY = /(?:\b(?:vnd|vnđ|dong|đong|đồng)\b|[₫đĐ])/iu;
const AMOUNT_TOKEN = /\d{1,3}(?:[., '\u2019]\d{3})+(?:[.,]\d{2})?(?![\d/.,-])|\d{1,12}(?:[.,]\d{2})?(?![\d/.,-])/g;
let scanInProgress = false;

function fold(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
}

function amountTokens(rawLine) {
  const line = rawLine.replace(/[\u00a0\u2009\u202f]/g, ' ');
  return [...line.matchAll(AMOUNT_TOKEN)].flatMap(match => {
    const token = match[0];
    const normalized = token.replace(/[.,]\d{2}$/, '').replace(/[., '\u2019]/g, '');
    const value = Number(normalized);
    if (!Number.isSafeInteger(value) || value <= 0 || value > 999999999999) return [];
    const before = line.slice(0, match.index);
    const after = line.slice(match.index + token.length);
    const prefixed = /(?:\b(?:vnd|vnđ|đồng)|[₫đĐ])\s*[+−-]?\s*$/iu.test(before);
    if (/(?:[\p{L}\d/.,]|\d-)$/u.test(before) && !prefixed) return [];
    const currency = /^\s*(?:vnd\b|vnđ\b|đồng\b|[₫đĐ])/iu.test(after) || prefixed;
    return [{ value, currency, grouped: /[., '\u2019]\d{3}/.test(token), at: match.index }];
  });
}

function extractAmount(lines) {
  const candidates = [];
  const add = (tokens, score) => {
    for (const token of tokens) {
      candidates.push({ value: token.value, score: score + (token.currency ? 12 : 0) + (token.grouped ? 4 : 0) });
    }
  };

  for (const [index, line] of lines.entries()) {
    const lower = fold(line);
    if (NOTE_LABEL.test(lower)) continue;
    const exclusion = AMOUNT_EXCLUSIONS.exec(lower);
    for (const [label, score] of AMOUNT_LABELS) {
      const match = label.exec(lower);
      if (!match || (exclusion && exclusion.index <= match.index)) continue;
      const end = match.index + match[0].length;
      const valueArea = exclusion ? line.slice(0, exclusion.index) : line;
      let tokens = amountTokens(valueArea).filter(token => token.at >= end);
      if (!tokens.length && lines[index + 1]) {
        // A stacked amount field may put its value directly below the label.
        const nextLine = lines[index + 1];
        if (/^\s*[+:−-]?\s*(?:vnd|vnđ|đ|₫)?\s*\d/iu.test(nextLine)
          && !AMOUNT_EXCLUSIONS.test(fold(nextLine))) {
          tokens = amountTokens(nextLine);
        }
      }
      add(tokens, score);
      break;
    }
    if (exclusion) continue;
    const tokens = amountTokens(line);
    add(tokens.filter(token => token.currency), 40);
    if (tokens.length === 1 && /^\s*[+:−-]?\s*\d[\d., '\u2019]*\s*$/.test(line)) {
      add(tokens.filter(token => token.grouped), 20);
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.value - a.value);
  return candidates[0]?.value ?? null;
}

function validDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (y < 1970 || y > 2199 || m < 1 || m > 12 || d < 1) return '';
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() + 1 !== m) return '';
  return [String(y), String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
}

function dateIn(line) {
  const iso = /\b(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?=\b|T\d)/.exec(line);
  if (iso) {
    const [, year, month, day] = iso;
    const date = validDate(year, month, day);
    if (date) return date;
  }
  const vi = /\b(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})\b/.exec(line)
    ?? /\b(\d{1,2})\s+thang\s+(\d{1,2})\s+(?:nam\s+)?(\d{4})\b/.exec(fold(line));
  if (!vi) return '';
  const [, day, month, year] = vi;
  return validDate(year.length === 2 ? `20${year}` : year, month, day);
}

function timeIn(line) {
  const match = /(?:\b|\dT)([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)(?:\s*:\s*[0-5]\d)?(?:\s*(AM|PM)\b|\b)/i.exec(line);
  if (!match) return '';
  const [, hour, minute, period] = match;
  const hours = period ? Number(hour) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0) : Number(hour);
  return `${String(hours).padStart(2, '0')}:${minute}`;
}

function extractDateTime(lines) {
  const entries = lines.map((line, index) => ({
    index,
    date: dateIn(line),
    time: timeIn(line),
    preferred: DATE_LABEL.test(fold(line)) || (index > 0 && DATE_LABEL.test(fold(lines[index - 1]))),
  }));
  const entry = entries.find(item => item.date && item.preferred) ?? entries.find(item => item.date);
  const nearbyTime = entry && (
    entry.time || entries[entry.index + 1]?.time || entries[entry.index - 1]?.time
  );
  return {
    date: entry?.date || '',
    time: nearbyTime || entries.find(item => item.preferred && item.time)?.time
      || entries.find(item => item.time)?.time || '',
  };
}

function extractNote(lines) {
  for (const [index, line] of lines.entries()) {
    const label = NOTE_LABEL.exec(fold(line));
    if (!label) continue;
    const inline = line.slice(label[0].length).replace(/^\s*[:|;–—-]?\s*/, '').trim();
    if (inline && inline !== '-') return inline;
    const following = lines[index + 1];
    if (following && !AMOUNT_EXCLUSIONS.test(fold(following)) && !DATE_LABEL.test(fold(following))
      && !AMOUNT_LABELS.some(([pattern]) => pattern.test(fold(following)))) {
      return following;
    }
  }
  if (lines.some(line => BANK_CONTEXT.test(fold(line)))) return '';
  const merchant = lines.slice(0, 5).find(line =>
    /^[\p{L}\p{N}][\p{L}\p{N} &.'’_-]{2,55}$/u.test(line)
    && /\p{L}/u.test(line) && !dateIn(line) && !CURRENCY.test(fold(line))
    && !/\b(?:hoa\s+don|bien\s+lai|receipt|invoice|payment|phieu|tel|hotline|dia\s+chi|tax|thue)\b/.test(fold(line)));
  return merchant || '';
}

export function parseReceipt(text) {
  const clean = String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n').trim();
  const lines = clean.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
  return {
    amount: extractAmount(lines),
    ...extractDateTime(lines),
    note: extractNote(lines).slice(0, 250),
    text: clean,
  };
}

async function prepareImage(source) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error('Không mở được ảnh. Hãy chọn ảnh JPG, PNG hoặc ảnh chụp màn hình.'));
    image.src = source;
  });
  const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Không chuyển đổi được ảnh.'));
    }, 'image/png');
  });
}

export async function recognizeReceipt(imageDataUrl, progressCallback = () => {}) {
  if (scanInProgress) throw new Error('Đang quét một ảnh khác. Vui lòng đợi ảnh đó xử lý xong.');
  if (typeof imageDataUrl !== 'string' || !/^(?:data:image\/|blob:)/i.test(imageDataUrl)) {
    throw new Error('Vui lòng chọn ảnh trên thiết bị.');
  }
  scanInProgress = true;
  let worker;
  let timer;
  let rejectPending;
  let lastProgress = -1;
  const update = progress => {
    if (progress <= lastProgress) return;
    lastProgress = progress;
    progressCallback(progress);
  };
  const failure = new Promise((_, reject) => {
    rejectPending = reject;
    timer = setTimeout(() => reject(new Error('Ảnh mất quá lâu để xử lý. Thử cắt gọn phần biên lai.')), 60000);
  });

  const scan = async () => {
    update(0);
    const prepared = await prepareImage(imageDataUrl);
    update(0.06);
    const { createWorker, OEM, PSM } = (await import('./ocr-assets/tesseract.esm.min.js')).default;
    worker = await createWorker(['vie', 'eng'], OEM.LSTM_ONLY, {
      workerPath: new URL('worker.min.js', ASSETS).href,
      workerBlobURL: false,
      corePath: ASSETS.href,
      langPath: ASSETS.href,
      errorHandler: reason => rejectPending(new Error(String(reason))),
      logger: ({ status, progress }) => {
        if (!Number.isFinite(progress)) return;
        if (status === 'loading tesseract core') update(0.07 + progress * 0.09);
        if (status === 'initializing tesseract') update(0.16 + progress * 0.08);
        if (status === 'loading language traineddata') update(0.24 + progress * 0.2);
        if (status === 'initializing api') update(0.44 + progress * 0.09);
        if (status === 'recognizing text') update(0.53 + progress * 0.45);
      },
    });
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const { data } = await worker.recognize(prepared);
    if (!data.text?.trim()) throw new Error('Chưa đọc được chữ trên ảnh. Hãy thử ảnh rõ hơn hoặc dán nội dung.');
    update(1);
    return parseReceipt(data.text);
  };
  const scanResult = scan();
  try {
    return await Promise.race([scanResult, failure]);
  } finally {
    clearTimeout(timer);
    scanInProgress = false;
    if (worker) await worker.terminate();
    else scanResult.finally(() => worker?.terminate()).catch(() => {});
  }
}
