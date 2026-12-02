import {parseReceipt, type ReceiptResult} from '../../shared/receipt';
import {t} from '../i18n';

// Tesseract (Vietnamese + English) runs on the device from files served under /ocr/.
const BASE = new URL('/ocr/', location.origin).href;
let busy = false;

interface TesseractModule {
  createWorker(langs: string[], oem: number, options: Record<string, unknown>): Promise<{
    setParameters(params: Record<string, unknown>): Promise<unknown>;
    recognize(image: Blob): Promise<{data: {text: string}}>;
    terminate(): Promise<unknown>;
  }>;
  OEM: {LSTM_ONLY: number};
  PSM: {AUTO: number};
}

export async function readReceipt(image: Blob, onProgress: (value: number) => void = () => {}): Promise<ReceiptResult> {
  if (busy) throw new Error(t('Đang đọc một ảnh khác.'));
  busy = true;
  let worker: Awaited<ReturnType<TesseractModule['createWorker']>> | undefined;
  let last = 0;
  const report = (value: number) => {
    if (value > last) onProgress(last = value);
  };
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(t('Ảnh mất quá lâu để đọc.'))), 60000));
  try {
    const run = async () => {
      report(0.02);
      const module = await import(/* @vite-ignore */ BASE + 'tesseract.esm.min.js') as {default: TesseractModule};
      const {createWorker, OEM, PSM} = module.default;
      worker = await createWorker(['vie', 'eng'], OEM.LSTM_ONLY, {
        workerPath: BASE + 'worker.min.js', workerBlobURL: false, corePath: BASE, langPath: BASE,
        logger: ({status, progress}: {status: string; progress: number}) => {
          if (!Number.isFinite(progress)) return;
          if (status === 'loading language traineddata') report(0.1 + progress * 0.3);
          if (status === 'initializing api') report(0.4 + progress * 0.1);
          if (status === 'recognizing text') report(0.5 + progress * 0.48);
        },
      });
      await worker.setParameters({tessedit_pageseg_mode: PSM.AUTO});
      const {data} = await worker.recognize(image);
      report(1);
      return parseReceipt(data.text || '');
    };
    return await Promise.race([run(), timeout]);
  } finally {
    busy = false;
    worker?.terminate().catch(() => {});
  }
}
