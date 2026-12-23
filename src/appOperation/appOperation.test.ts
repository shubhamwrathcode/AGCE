import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('react-native-device-info', () => ({
  getUniqueIdSync: () => 'device',
  getVersion: () => '1',
}));
jest.mock('../helper/Constants', () => ({ BASE_URL: 'https://example.test' }));
jest.mock('./lib/guest', () => () => ({}));
jest.mock('./lib/customer', () => () => ({}));

import { AppOperation } from './index';

const reply = (status: number, body: string) => ({
  ok: status >= 200 && status < 300,
  status,
  text: () => Promise.resolve(body),
});
const fetchMock = jest.fn<(url: string, init: any) => Promise<any>>();

beforeEach(() => {
  fetchMock.mockReset();
  (globalThis as any).fetch = fetchMock;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const post = () => new AppOperation().post('order', {});

describe('error kinds', () => {
  it.each([
    [400, 'rejected'],
    [409, 'rejected'],
    [429, 'rejected'],
    [408, 'uncertain'],
    [500, 'uncertain'],
    [504, 'uncertain'],
  ])('POST %i is %s', async (status, kind) => {
    fetchMock.mockResolvedValue(reply(status, '{"code":"SERVER_CODE","message":"text"}'));
    await expect(post()).rejects.toMatchObject({
      kind,
      httpStatus: status,
      code: 'SERVER_CODE',
      message: 'text',
    });
  });

  it('is uncertain when a successful POST is unreadable or the connection drops', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, '<html>'));
    await expect(post()).rejects.toMatchObject({ kind: 'uncertain' });
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(post()).rejects.toMatchObject({ kind: 'uncertain' });
  });

  it('marks failed reads as unavailable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(new AppOperation().get('x')).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('times out while the response body is still loading', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation((_url, init) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () =>
              reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
            );
          }),
      }),
    );
    const result = expect(post()).rejects.toMatchObject({
      kind: 'uncertain',
      message: 'Request timed out. Please check your connection.',
    });
    await jest.advanceTimersByTimeAsync(30000);
    await result;
  });
});

describe('getShared', () => {
  it('joins an identical running read, but not across a change', async () => {
    const api = new AppOperation();
    const finish: Array<() => void> = [];
    fetchMock.mockImplementation((_url, init) =>
      init.method === 'GET'
        ? new Promise(resolve => {
            finish.push(() => resolve(reply(200, '{"success":true}')));
          })
        : Promise.resolve(reply(200, '{"success":true}')),
    );
    const first = api.getShared('balance');
    const second = api.getShared('balance');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await api.post('order', {});
    const third = api.getShared('balance');
    expect(finish).toHaveLength(2);
    finish.forEach(done => done());
    await Promise.all([first, second, third]);
  });
});
