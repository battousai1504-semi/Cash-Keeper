import type {AiReading} from '../../shared/types';
import {api} from './api';

/** Asks the server to read a payment photo with AI. Null means: use the on-device reader (`readReceipt`) instead. */
export async function readWithAi(path: string, options: {body?: Blob; headers?: Record<string, string>} = {}): Promise<AiReading | null> {
  if (!navigator.onLine) return null;
  try {
    const headers = options.body ? {...options.headers, 'content-type': options.body.type || 'image/jpeg'} : options.headers;
    return (await api<{reading: AiReading | null}>(path, {method: 'POST', body: options.body, headers, timeout: 25000})).reading;
  } catch {
    return null;
  }
}
