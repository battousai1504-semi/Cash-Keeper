import type {Category, Entry} from '../../shared/types';
import {money} from '../../shared/money';
import {longDayLabel} from './format';
import {t} from '../i18n';

function loadImage(blob: Blob): Promise<ImageBitmap | null> {
  return createImageBitmap(blob).catch(() => null);
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  context.beginPath();
  context.roundRect(x, y, w, h, r);
}

/** Draws a shareable card for one transaction and hands it to the iOS share sheet. */
export async function shareEntry(entry: Entry, category: Category | undefined, photo: Blob | null) {
  const width = 1080, height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const color = category?.color ?? '#2F8BFF';
  const bitmap = photo ? await loadImage(photo) : null;
  if (bitmap) {
    const scale = Math.max(width / bitmap.width, height / bitmap.height);
    context.drawImage(bitmap, (width - bitmap.width * scale) / 2, (height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
    bitmap.close();
  } else {
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, '#0B0B0D');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    context.font = '360px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    context.textAlign = 'center';
    context.fillText(category?.emoji ?? '✨', width / 2, 640);
  }
  const shade = context.createLinearGradient(0, height * 0.45, 0, height);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.82)');
  context.fillStyle = shade;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = color;
  context.lineWidth = 16;
  roundRect(context, 8, 8, width - 16, height - 16, 64);
  context.stroke();

  const font = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif';
  context.textAlign = 'left';
  context.font = `600 44px ${font}`;
  const pill = `${category?.emoji ?? ''} ${category?.name ?? t('Giao dịch')}`.trim();
  const pillWidth = context.measureText(pill).width + 64;
  context.fillStyle = color;
  roundRect(context, 64, 64, pillWidth, 84, 42);
  context.fill();
  context.fillStyle = '#fff';
  context.fillText(pill, 96, 121);

  context.font = `800 120px ${font}`;
  context.fillText(money(entry.amount, entry.type === 'income' ? '+' : '-'), 64, height - 250);
  context.font = `500 48px ${font}`;
  context.fillStyle = 'rgba(255,255,255,0.88)';
  if (entry.note) context.fillText(entry.note.slice(0, 40), 64, height - 170);
  context.font = `500 38px ${font}`;
  context.fillStyle = 'rgba(255,255,255,0.65)';
  context.fillText(`${longDayLabel(entry.date)}${entry.time ? ' · ' + entry.time : ''}`, 64, height - 105);
  context.textAlign = 'right';
  context.fillText('CashKeeper', width - 64, height - 105);

  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error(t('Không tạo được ảnh.'))), 'image/jpeg', 0.9));
  const file = new File([blob], `giao-dich-${entry.date}.jpg`, {type: 'image/jpeg'});
  const text = `${category?.name ?? t('Giao dịch')}: ${money(entry.amount)}${entry.note ? ' – ' + entry.note : ''}`;
  if (navigator.canShare?.({files: [file]})) {
    try {
      await navigator.share({files: [file], text});
    } catch (error) {
      if ((error as Error).name !== 'AbortError') throw error;
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), {href: url, download: file.name});
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const link = Object.assign(document.createElement('a'), {href: url, download: filename});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
