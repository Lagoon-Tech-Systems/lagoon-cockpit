import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useServerStore } from '../../stores/serverStore';
import type { StackSummary } from '../../stores/dashboardStore';
import StackDetailScreen from '../../../app/stacks/[name]';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

const mockPush = jest.fn();
let mockName = 'web';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ name: mockName }),
  useRouter: () => ({ push: mockPush }),
  Stack: { Screen: () => null },
}));

function stack(name: string, running: number): StackSummary {
  return {
    name,
    containerCount: 2,
    running,
    stopped: 2 - running,
    unhealthy: 0,
    status: running === 2 ? 'running' : 'partial',
    containers: [
      {
        id: 'c1',
        name: `${name}-app`,
        image: 'nginx:latest',
        state: 'running',
        status: 'Up 2 hours',
        health: null,
        composeProject: name,
        composeService: 'app',
        ports: [],
        networkMode: [],
      },
    ],
  };
}

beforeEach(() => {
  mockApiFetch.mockReset();
  mockPush.mockReset();
  mockName = 'web';
  useServerStore.setState({ userRole: 'viewer' });
});

it('loads the stack named in the route and lists its containers', async () => {
  mockApiFetch.mockResolvedValueOnce(stack('web', 1));
  await render(<StackDetailScreen />);

  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(mockApiFetch).toHaveBeenCalledWith('/api/stacks/web');
  expect(await screen.findByText('2 containers | 1 running')).toBeTruthy();
  expect(screen.getByText('web-app')).toBeTruthy();
  expect(screen.queryByText('Start All')).toBeNull();
});

it('loads again when the route names another stack', async () => {
  mockApiFetch.mockResolvedValueOnce(stack('web', 1)).mockResolvedValueOnce(stack('db', 2));
  const view = await render(<StackDetailScreen />);
  await screen.findByText('2 containers | 1 running');

  mockName = 'db';
  await view.rerender(<StackDetailScreen />);

  expect(await screen.findByText('2 containers | 2 running')).toBeTruthy();
  expect(mockApiFetch).toHaveBeenCalledTimes(2);
  expect(mockApiFetch).toHaveBeenLastCalledWith('/api/stacks/db');
});

it('lets an admin restart the stack, then loads it again', async () => {
  useServerStore.setState({ userRole: 'admin' });
  mockApiFetch
    .mockResolvedValueOnce(stack('web', 1))
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce(stack('web', 2));
  await render(<StackDetailScreen />);
  await screen.findByText('2 containers | 1 running');

  await act(async () => fireEvent.press(screen.getByText('Restart All')));
  await act(async () => fireEvent.press(screen.getAllByText('Restart All').at(-1)!));

  expect(mockApiFetch).toHaveBeenCalledWith('/api/stacks/web/restart', { method: 'POST' });
  expect(await screen.findByText('2 containers | 2 running')).toBeTruthy();
});

it('opens a container from the list', async () => {
  mockApiFetch.mockResolvedValueOnce(stack('web', 1));
  await render(<StackDetailScreen />);
  await act(async () => fireEvent.press(await screen.findByText('web-app')));
  expect(mockPush).toHaveBeenCalledWith('/containers/c1');
});

it('keeps the stack the route names when an earlier answer arrives late', async () => {
  let answerWeb: (s: StackSummary) => void = () => {};
  mockApiFetch
    .mockReturnValueOnce(new Promise<StackSummary>((resolve) => (answerWeb = resolve)))
    .mockResolvedValueOnce(stack('db', 2));
  const view = await render(<StackDetailScreen />);

  mockName = 'db';
  await view.rerender(<StackDetailScreen />);
  expect(await screen.findByText('2 containers | 2 running')).toBeTruthy();

  await act(async () => answerWeb(stack('web', 1)));
  expect(screen.queryByText('2 containers | 1 running')).toBeNull();
  expect(screen.getByText('2 containers | 2 running')).toBeTruthy();
});
