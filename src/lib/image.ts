import {t} from '../i18n';
async function decode(source: Blob): Promise<{draw: CanvasImageSource; width: number; height: number; close(): void}> {
  if ('createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(source);
      return {draw: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close()};
    } catch { /* fall back to an <img> element, which handles more formats on Safari */ }
  }
  const url = URL.createObjectURL(source);
  const image = new Image();
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error(t('Không mở được ảnh này. Hãy thử ảnh JPEG, PNG hoặc ảnh chụp màn hình.')));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
  return {draw: image, width: image.naturalWidth, height: image.naturalHeight, close: () => {}};
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t('Không xử lý được ảnh.'))), 'image/jpeg', quality));
}

async function render(image: Awaited<ReturnType<typeof decode>>, maxSide: number, quality: number, square = false): Promise<Blob> {
  const canvas = document.createElement('canvas');
  if (square) {
    const side = Math.min(image.width, image.height);
    const size = Math.min(maxSide, side);
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d')!;
    context.drawImage(image.draw, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
  } else {
    const ratio = Math.min(1, maxSide / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image.draw, 0, 0, canvas.width, canvas.height);
  }
  return toBlob(canvas, quality);
}

/** Produces the stored photo (max 1600px) and a small thumbnail for calendars and grids. */
export async function preparePhoto(file: Blob): Promise<{full: Blob; thumb: Blob}> {
  if (file.size > 40 * 1024 * 1024) throw new Error(t('Ảnh lớn hơn 40 MB.'));
  const image = await decode(file);
  try {
    return {full: await render(image, 1600, 0.82), thumb: await render(image, 420, 0.74)};
  } finally {
    image.close();
  }
}

/** Square avatar or sticker as a data URL. */
export async function squareDataUrl(file: Blob, size: number): Promise<string> {
  const image = await decode(file);
  try {
    const blob = await render(image, size, 0.85, true);
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } finally {
    image.close();
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, base64] = dataUrl.split(',');
  const type = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  return new Blob([bytes], {type});
}

/** Opens the camera or photo library and resolves with the chosen file. */
export function pickImage(source: 'camera' | 'library'): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (source === 'camera') input.capture = 'environment';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(input.files?.[0] ?? null);
      input.remove();
    });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    document.body.append(input);
    input.click();
  });
}
