import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ContainerDetailScreen from '../../../app/containers/[id]';
import { useServerStore } from '../../stores/serverStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

let mockId = 'aaa111';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: mockId }),
  Stack: { Screen: () => null },
}));

function detail(name: string, image: string) {
  return {
    container: { Name: `/${name}`, Config: { Image: image, Env: [] }, State: { Status: 'running', RestartCount: 0 } },
    stats: null,
  };
}

beforeEach(() => {
  mockApiFetch.mockReset();
  mockId = 'aaa111';
});

it('loads the container named in the route', async () => {
  mockApiFetch.mockResolvedValueOnce(detail('web', 'nginx:1.27'));
  await render(<ContainerDetailScreen />);
  expect(await screen.findByText('nginx:1.27')).toBeTruthy();
  expect(mockApiFetch).toHaveBeenCalledWith('/api/containers/aaa111');
});

it('shows the error when the container cannot be loaded', async () => {
  mockApiFetch.mockRejectedValueOnce(new Error('Container not found'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await render(<ContainerDetailScreen />);
  expect(await screen.findByText('Container not found')).toBeTruthy();
});

it('keeps the container the route names when an earlier answer arrives late', async () => {
  let answerFirst: (d: ReturnType<typeof detail>) => void = () => {};
  mockApiFetch
    .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
    .mockResolvedValueOnce(detail('db', 'postgres:17'));
  const view = await render(<ContainerDetailScreen />);

  mockId = 'bbb222';
  await view.rerender(<ContainerDetailScreen />);
  expect(await screen.findByText('postgres:17')).toBeTruthy();

  await act(async () => answerFirst(detail('web', 'nginx:1.27')));
  expect(screen.queryByText('nginx:1.27')).toBeNull();
  expect(screen.getByText('postgres:17')).toBeTruthy();
});

it('names the admin action for what it does, and says the container will not be running', async () => {
  useServerStore.setState({ userRole: 'admin' });
  mockApiFetch.mockResolvedValueOnce(detail('web', 'nginx:1.27'));
  await render(<ContainerDetailScreen />);
  await screen.findByText('nginx:1.27');

  expect(screen.queryByText('Rebuild')).toBeNull();
  await act(async () => fireEvent.press(screen.getByText('Remove & pull')));

  expect(screen.getByText(/will not be running/)).toBeTruthy();
  expect(screen.queryByText(/Rebuild/)).toBeNull();
});
