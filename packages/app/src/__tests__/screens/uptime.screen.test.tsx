import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import UptimeListScreen from '../../../app/manage/uptime';
import UptimeCreateScreen from '../../../app/manage/uptime-create';
import UptimeDetailScreen from '../../../app/manage/uptime-detail';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

let mockParams: { id?: string } = {};
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

const PRO = '/api/ext/cockpit-pro';

// The shapes the uptime extension answers with. They are pinned on the API side
// by packages/api/__tests__/uptime-contract.test.js: change a field there and here.
const MONITOR = {
  id: 'm1',
  name: 'Website',
  url: 'https://app.example.test/health',
  type: 'http',
  method: 'HEAD',
  expected_status: 204,
  timeout_ms: 5000,
  interval_seconds: 300,
  headers: null,
  body: null,
  enabled: 1,
  created_at: '2026-12-10 10:00:00',
  updated_at: '2026-12-10 10:00:00',
};
const PERIOD = { uptime_percent: 99.5, avg_response_time_ms: 120, total_checks: 10, total_downtime_seconds: 0 };
const STATS = { '24h': PERIOD, '7d': { ...PERIOD, uptime_percent: 98.25 }, '30d': { ...PERIOD, uptime_percent: 97 } };
const CHECK = {
  id: 7,
  monitor_id: 'm1',
  status: 'down',
  response_time_ms: 80,
  status_code: 503,
  error_message: 'Expected status 204, got 503',
  checked_at: '2026-12-10 10:05:00',
};

function answer(answers: Record<string, unknown>) {
  mockApiFetch.mockImplementation((path: string) =>
    path in answers ? Promise.resolve(answers[path]) : Promise.reject(new Error(`no answer for ${path}`)),
  );
}

function sentBody(method: string) {
  const call = mockApiFetch.mock.calls.find(([, options]) => options?.method === method);
  return JSON.parse(call[1].body);
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'pro', features: ['uptime_monitoring'], isLoaded: true });
  mockParams = {};
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
});

describe('uptime list', () => {
  it('shows a monitor with its address and last response time', async () => {
    answer({
      [`${PRO}/uptime/monitors`]: {
        monitors: [{ ...MONITOR, last_status: 'up', last_response_time: 120, last_checked_at: '2026-12-10 10:05:00' }],
      },
    });
    await render(<UptimeListScreen />);

    await screen.findByText('Website');
    expect(screen.getByText('https://app.example.test/health')).toBeTruthy();
    expect(screen.getByText('120ms')).toBeTruthy();
  });

  it('marks a disabled monitor as paused', async () => {
    answer({
      [`${PRO}/uptime/monitors`]: {
        monitors: [{ ...MONITOR, enabled: 0, last_status: null, last_response_time: null, last_checked_at: null }],
      },
    });
    await render(<UptimeListScreen />);

    await screen.findByText('Paused');
  });
});

describe('uptime create', () => {
  it('sends an http monitor in the fields the API reads', async () => {
    mockApiFetch.mockResolvedValue({ monitor: MONITOR });
    await render(<UptimeCreateScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Production API'), 'Website');
    await fireEvent.changeText(screen.getByPlaceholderText('https://example.com/health'), 'https://app.example.test/health');
    await fireEvent.press(screen.getByText('HEAD'));
    await fireEvent.changeText(screen.getByPlaceholderText('200'), '204');
    await fireEvent.press(screen.getByText('Create Monitor'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('POST')).toEqual({
      name: 'Website',
      type: 'http',
      url: 'https://app.example.test/health',
      method: 'HEAD',
      expected_status: 204,
      timeout_ms: 10000,
      interval_seconds: 300,
    });
  });

  it('sends a tcp monitor as host:port', async () => {
    mockApiFetch.mockResolvedValue({ monitor: MONITOR });
    await render(<UptimeCreateScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Production API'), 'Database');
    await fireEvent.press(screen.getByText('TCP'));
    await fireEvent.changeText(screen.getByPlaceholderText('example.com'), 'db.example.test');
    await fireEvent.changeText(screen.getByPlaceholderText('443'), '5432');
    await fireEvent.press(screen.getByText('Create Monitor'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('POST')).toEqual({
      name: 'Database',
      type: 'tcp',
      url: 'db.example.test:5432',
      timeout_ms: 10000,
      interval_seconds: 300,
    });
  });

  it('fills the form from the monitor it edits', async () => {
    mockParams = { id: 'm1' };
    answer({ [`${PRO}/uptime/monitors/m1`]: { monitor: MONITOR, recentChecks: [], stats: STATS } });
    await render(<UptimeCreateScreen />);

    await screen.findByDisplayValue('Website');
    expect(screen.getByDisplayValue('https://app.example.test/health')).toBeTruthy();
    expect(screen.getByDisplayValue('204')).toBeTruthy();
    expect(screen.getByDisplayValue('5000')).toBeTruthy();
  });
});

describe('uptime detail', () => {
  beforeEach(() => {
    mockParams = { id: 'm1' };
  });

  it('shows the monitor, its uptime by period and its checks', async () => {
    answer({
      [`${PRO}/uptime/monitors/m1`]: { monitor: MONITOR, recentChecks: [CHECK], stats: STATS },
      [`${PRO}/uptime/monitors/m1/stats`]: { stats: STATS },
      [`${PRO}/uptime/monitors/m1/checks?limit=20`]: { checks: [CHECK], total: 1, limit: 20, offset: 0 },
    });
    await render(<UptimeDetailScreen />);

    await screen.findByText('Website');
    expect(screen.getByText('https://app.example.test/health')).toBeTruthy();
    expect(screen.getByText('99.50%')).toBeTruthy();
    expect(screen.getByText('98.25%')).toBeTruthy();
    expect(screen.getByText('97.00%')).toBeTruthy();
    expect(screen.getByText('Expected status 204, got 503')).toBeTruthy();
  });

  it("reads a check's time as UTC", async () => {
    answer({
      [`${PRO}/uptime/monitors/m1`]: { monitor: MONITOR, recentChecks: [CHECK], stats: STATS },
      [`${PRO}/uptime/monitors/m1/stats`]: { stats: STATS },
      [`${PRO}/uptime/monitors/m1/checks?limit=20`]: { checks: [CHECK], total: 1, limit: 20, offset: 0 },
    });
    await render(<UptimeDetailScreen />);

    const utc = new Date('2026-12-10T10:05:00Z').toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    expect(await screen.findByText(utc)).toBeTruthy();
  });

  it('offers Resume on a disabled monitor', async () => {
    answer({
      [`${PRO}/uptime/monitors/m1`]: { monitor: { ...MONITOR, enabled: 0 }, recentChecks: [], stats: STATS },
      [`${PRO}/uptime/monitors/m1/stats`]: { stats: STATS },
      [`${PRO}/uptime/monitors/m1/checks?limit=20`]: { checks: [], total: 0, limit: 20, offset: 0 },
    });
    await render(<UptimeDetailScreen />);

    await screen.findByText('Resume');
  });
});
