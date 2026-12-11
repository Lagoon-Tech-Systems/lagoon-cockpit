import { act, render, screen } from '@testing-library/react-native';
import EventDetailScreen from '../../../app/events/[eventId]';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

let mockEventId = '1';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ eventId: mockEventId }),
  Stack: { Screen: () => null },
}));

function event(id: number, ruleName: string) {
  return {
    event: {
      id,
      rule_id: 1,
      rule_name: ruleName,
      metric: 'cpu_percent',
      value: 95,
      threshold: 90,
      message: null,
      severity: 'critical',
      created_at: '2026-12-10 10:00:00',
    },
  };
}

// The screen also loads a trend chart and the busiest containers once the event is known.
function otherAnswers(path: string) {
  if (path.startsWith('/api/metrics/')) return Promise.resolve({ buckets: [] });
  if (path === '/api/containers') return Promise.resolve({ containers: [] });
  return undefined;
}

let eventAnswers: Record<string, Promise<unknown>>;

beforeEach(() => {
  mockEventId = '1';
  eventAnswers = {};
  mockApiFetch.mockReset();
  mockApiFetch.mockImplementation((path: string) => {
    const other = otherAnswers(path);
    if (other) return other;
    const answer = eventAnswers[path];
    if (answer) return answer;
    return Promise.reject(new Error(`no answer for ${path}`));
  });
});

it('loads the event named in the route', async () => {
  eventAnswers['/api/alerts/events/1'] = Promise.resolve(event(1, 'High CPU'));
  await render(<EventDetailScreen />);
  expect(await screen.findByText('High CPU: cpu_percent 95')).toBeTruthy();
});

it('shows the error when the event cannot be loaded', async () => {
  eventAnswers['/api/alerts/events/1'] = Promise.reject(new Error('Event not found'));
  await render(<EventDetailScreen />);
  expect(await screen.findByText('Event not found')).toBeTruthy();
});

it('keeps the event the route names when an earlier answer arrives late', async () => {
  let answerFirst: (e: ReturnType<typeof event>) => void = () => {};
  eventAnswers['/api/alerts/events/1'] = new Promise((resolve) => (answerFirst = resolve));
  eventAnswers['/api/alerts/events/2'] = Promise.resolve(event(2, 'High memory'));
  const view = await render(<EventDetailScreen />);

  mockEventId = '2';
  await view.rerender(<EventDetailScreen />);
  expect(await screen.findByText('High memory: cpu_percent 95')).toBeTruthy();

  await act(async () => answerFirst(event(1, 'High CPU')));
  expect(screen.queryByText('High CPU: cpu_percent 95')).toBeNull();
  expect(screen.getByText('High memory: cpu_percent 95')).toBeTruthy();
});

it('hides the previous alert while the next one the route names loads', async () => {
  let answerSecond: (e: ReturnType<typeof event>) => void = () => {};
  eventAnswers['/api/alerts/events/1'] = Promise.resolve(event(1, 'High CPU'));
  eventAnswers['/api/alerts/events/2'] = new Promise((resolve) => (answerSecond = resolve));
  const view = await render(<EventDetailScreen />);
  expect(await screen.findByText('High CPU: cpu_percent 95')).toBeTruthy();

  mockEventId = '2';
  await view.rerender(<EventDetailScreen />);
  expect(screen.queryByText('High CPU: cpu_percent 95')).toBeNull();

  await act(async () => answerSecond(event(2, 'High memory')));
  expect(screen.getByText('High memory: cpu_percent 95')).toBeTruthy();
});

it("hides the previous alert's error while the next one the route names loads", async () => {
  let answerSecond: (e: ReturnType<typeof event>) => void = () => {};
  eventAnswers['/api/alerts/events/1'] = Promise.reject(new Error('Event not found'));
  eventAnswers['/api/alerts/events/2'] = new Promise((resolve) => (answerSecond = resolve));
  const view = await render(<EventDetailScreen />);
  expect(await screen.findByText('Event not found')).toBeTruthy();

  mockEventId = '2';
  await view.rerender(<EventDetailScreen />);
  expect(screen.queryByText('Event not found')).toBeNull();

  await act(async () => answerSecond(event(2, 'High memory')));
  expect(screen.getByText('High memory: cpu_percent 95')).toBeTruthy();
});
