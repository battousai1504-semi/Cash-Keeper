import {t} from '../i18n';
export class ApiError extends Error {
  constructor(public status: number, message: string, public offline = false) {
    super(message);
  }
}

interface Options {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  timeout?: number;
}

export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout ?? 20000);
  const headers: Record<string, string> = {...options.headers};
  let body = options.body;
  if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.json);
  }
  let response: Response;
  try {
    response = await fetch(path, {method: options.method ?? (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin', cache: 'no-store', signal: controller.signal});
  } catch {
    throw new ApiError(0, t('Không có kết nối mạng.'), true);
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json().catch(() => null) as (T & {error?: string}) | null;
  if (!response.ok) throw new ApiError(response.status, data?.error ? t(data.error) : t('Máy chủ không phản hồi. Hãy thử lại.'));
  return data as T;
}
