import {describe, expect, it, vi} from 'vitest';
import worker from '../worker/index';
import {clockTime, parseReading} from '../worker/extract';
import {createD1, createR2} from './d1';

const origin = 'https://cashkeeper.example';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
const answer = (extra: Record<string, unknown> = {}) => JSON.stringify({
  amount: 45000, sign: '-', direction: 'out', date: '2026-12-02', time: '03:14 PM', counterparty: 'Highlands Coffee', note: 'ca phe', confidence: 'high', ...extra,
});

async function setup(run?: (...args: unknown[]) => Promise<unknown>) {
  const env = {DB: createD1(), PHOTOS: createR2(), AI: run && {run}};
  const call = (path: string, init: RequestInit = {}, cookie = '') => worker.fetch(new Request(origin + path, {
    ...init, headers: {origin, ...(cookie && {cookie}), ...init.headers as Record<string, string>},
  }), env as never, {} as ExecutionContext);
  const signup = await call('/api/auth/signup', {method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({name: 'Minh An', email: 'an@example.com', password: 'mat-khau-123'})});
  const cookie = signup.headers.get('set-cookie')!.split(';')[0];
  const scan = async () => (await (await call('/api/scan', {method: 'POST', body: JPEG}, cookie)).json() as {reading: unknown}).reading;
  return {env, call, cookie, scan};
}

describe('AI answers', () => {
  it('reads a normal answer, also inside a markdown fence', () => {
    expect(parseReading('```json\n' + answer() + '\n```', 'Minh An')).toEqual(
      {amount: 45000, type: 'expense', date: '2026-12-02', time: '15:14', note: 'ca phe', counterparty: 'Highlands Coffee'});
  });

  it('drops values that cannot be right', () => {
    expect(parseReading(answer({amount: -5, date: '2999-01-01', time: '29:99', note: null, counterparty: 7}), 'Minh An'))
      .toEqual({amount: null, type: 'expense', date: '', time: '', note: '', counterparty: ''});
    for (const bad of ['', 'sorry', '{broken', null, undefined, 5, '[1]']) expect(parseReading(bad, 'Minh An')).toBeNull();
  });

  it('tells money in from money out', () => {
    const type = (extra: Record<string, unknown>) => parseReading(answer(extra), 'Minh An')?.type;
    expect(type({sign: '+', direction: 'out'})).toBe('income');
    expect(type({sign: '-', direction: 'in'})).toBe('expense');
    expect(type({sign: '', direction: 'in'})).toBe('income');
    expect(type({sign: '', direction: null})).toBe('expense');
    // The receiver is the account owner and the message names someone else.
    const received = {sign: '', direction: 'out', counterparty: 'NGUYEN MINH AN'};
    expect(type({...received, note: 'Techcombank;123;TRAN THI BE chuyen tien'})).toBe('income');
    expect(type({...received, note: 'NGUYEN MINH AN chuyen tien'})).toBe('expense');
    expect(type({...received, note: 'chuyen tien'})).toBe('expense');
    expect(type({...received, counterparty: 'LE VAN CU', note: 'TRAN THI BE chuyen tien'})).toBe('expense');
  });

  it('reads 12 and 24 hour times', () => {
    expect(['03:14 PM', '12:05 AM', '12:05 PM', '9:07', '21:45:10', ''].map(clockTime)).toEqual(['15:14', '00:05', '12:05', '09:07', '21:45', '']);
  });
});

describe('AI scan routes', () => {
  it('reads a photo for a signed-in user and respects the switch', async () => {
    const run = vi.fn(async () => ({choices: [{message: {content: answer()}}]}));
    const {call, cookie, scan} = await setup(run);
    expect((await call('/api/scan', {method: 'POST', body: JPEG})).status).toBe(401);
    expect(await scan()).toMatchObject({amount: 45000, type: 'expense'});
    const patch = await call('/api/me', {method: 'PATCH', headers: {'content-type': 'application/json'}, body: '{"aiScan":false}'}, cookie);
    expect((await patch.json() as {user: object}).user).toMatchObject({name: 'Minh An', aiScan: false});
    expect(await scan()).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('falls back when the model is missing, fails or the daily limit is reached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await (await setup()).scan()).toBeNull();

    const flaky = vi.fn(async () => ({choices: [{message: {content: answer()}}]} as unknown)).mockRejectedValueOnce(new Error('busy'));
    expect(await (await setup(flaky)).scan()).toMatchObject({amount: 45000});
    expect(flaky).toHaveBeenCalledTimes(2);

    const empty = vi.fn(async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); });
    expect(await (await setup(empty)).scan()).toBeNull();
    expect(empty).toHaveBeenCalledTimes(1);

    const run = vi.fn(async () => ({response: answer()}));
    const limited = await setup(run);
    await limited.scan();
    limited.env.DB.sqlite.exec('UPDATE rate_limits SET count = 1000');
    expect(await limited.scan()).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('reads the screenshot behind a quick link, only with its key', async () => {
    const run = vi.fn(async () => ({response: answer({sign: '+'})}));
    const {call, cookie} = await setup(run);
    const {url} = await (await call('/api/shortcut', {method: 'POST'}, cookie)).json() as {url: string};
    const form = new FormData();
    form.append('text', 'Số tiền 45.000 VND');
    form.append('photo', new File([JPEG], 'shot.jpg', {type: 'image/jpeg'}));
    const link = new URL(await (await call(new URL(url).pathname + new URL(url).search, {method: 'POST', body: form})).text());
    const path = `/api/quick/${link.pathname.slice(3)}/read`;
    expect((await call(path, {method: 'POST', headers: {'x-quick-key': 'x'.repeat(43)}})).status).toBe(404);
    expect(run).not.toHaveBeenCalled();
    const {reading} = await (await call(path, {method: 'POST', headers: {'x-quick-key': link.hash.slice(1)}})).json() as {reading: unknown};
    expect(reading).toMatchObject({amount: 45000, type: 'income'});
  });
});
