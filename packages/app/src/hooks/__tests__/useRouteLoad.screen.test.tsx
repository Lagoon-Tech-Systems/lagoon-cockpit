import { act, renderHook } from '@testing-library/react-native';
import { useRouteLoad } from '../useRouteLoad';

// Answers for each id, given out in order, one per request. Each makes its
// promise only when requested, so a failure waiting in the queue is not left unhandled.
let queue: Record<string, (() => Promise<string>)[]>;
const ok = (value: string) => () => Promise.resolve(value);
const fails = (message: string) => () => Promise.reject(new Error(message));

// One request function per id, as a screen's useCallback on its id would give.
const requests: Record<string, () => Promise<string>> = {};
function requestFor(id: string) {
  requests[id] ??= () => {
    const next = queue[id]?.shift();
    return next ? next() : Promise.reject(new Error(`no answer for ${id}`));
  };
  return requests[id];
}

function later<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (err: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function renderLoad(id: string) {
  return renderHook((key: string) => useRouteLoad(key, requestFor(key), 'Failed to load'), {
    initialProps: id,
  });
}

beforeEach(() => {
  queue = {};
});

it('shows the spinner again on Retry, then the item', async () => {
  const retried = later<string>();
  queue['1'] = [fails('Not found'), () => retried.promise];
  const { result } = await renderLoad('1');
  expect(result.current.error).toBe('Not found');

  let reload: Promise<void> = Promise.resolve();
  await act(async () => {
    reload = result.current.reload();
  });
  expect(result.current.loading).toBe(true);
  expect(result.current.error).toBeNull();

  await act(async () => {
    retried.resolve('item 1');
    await reload;
  });
  expect(result.current.data).toBe('item 1');
  expect(result.current.error).toBeNull();
  expect(result.current.loading).toBe(false);
});

it('keeps the item on screen while a refresh loads, then shows the new answer', async () => {
  const refresh = later<string>();
  queue['1'] = [ok('item 1'), () => refresh.promise];
  const { result } = await renderLoad('1');
  expect(result.current.data).toBe('item 1');

  let reload: Promise<void> = Promise.resolve();
  await act(async () => {
    reload = result.current.reload(false);
  });
  expect(result.current.data).toBe('item 1');
  expect(result.current.loading).toBe(false);

  await act(async () => {
    refresh.resolve('item 1, renamed');
    await reload;
  });
  expect(result.current.data).toBe('item 1, renamed');
});

it('keeps the item and shows the error when a refresh fails', async () => {
  queue['1'] = [ok('item 1'), fails('Server unreachable')];
  const { result } = await renderLoad('1');

  await act(() => result.current.reload(false));
  expect(result.current.data).toBe('item 1');
  expect(result.current.error).toBe('Server unreachable');
});

it('ignores a refresh of the previous item that ends after the route changed', async () => {
  const refresh = later<string>();
  queue['1'] = [ok('item 1'), () => refresh.promise];
  queue['2'] = [ok('item 2')];
  const { result, rerender } = await renderLoad('1');

  let reload: Promise<void> = Promise.resolve();
  await act(async () => {
    reload = result.current.reload(false);
  });
  await rerender('2');
  expect(result.current.data).toBe('item 2');

  await act(async () => {
    refresh.resolve('item 1, renamed');
    await reload;
  });
  expect(result.current.data).toBe('item 2');
  expect(result.current.loading).toBe(false);
});
