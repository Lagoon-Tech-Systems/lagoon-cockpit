import { AppState, type AppStateStatus } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useNetworkStatus } from '../useNetworkStatus';
import { useServerStore } from '../../stores/serverStore';

const SERVER = 'https://cockpit.example.test';
let foreground: (state: AppStateStatus) => void;
const fetchMock = jest.fn();

beforeEach(() => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    foreground = handler;
    return { remove: jest.fn() };
  });
  fetchMock.mockReset();
  global.fetch = fetchMock;
  useServerStore.setState({
    profiles: [{ id: 'p1', name: 'Home', url: SERVER, authMode: 'key', createdAt: 0 }],
    activeProfileId: 'p1',
  });
});

it('asks only the connected server whether it is reachable', async () => {
  fetchMock.mockResolvedValue({ ok: true });
  await renderHook(() => useNetworkStatus());

  await act(async () => foreground('active'));

  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${SERVER}/health`]);
});

it('reports offline when the connected server does not answer', async () => {
  fetchMock.mockRejectedValue(new Error('Network request failed'));
  const { result } = await renderHook(() => useNetworkStatus());

  await act(async () => foreground('active'));

  await waitFor(() => expect(result.current).toBe(false));
});

it('calls nothing when no server is connected', async () => {
  useServerStore.setState({ activeProfileId: null });
  await renderHook(() => useNetworkStatus());

  await act(async () => foreground('active'));

  expect(fetchMock).not.toHaveBeenCalled();
});
