import { act, render, screen } from '@testing-library/react-native';
import ContainersScreen from '../../../app/(tabs)/containers';
import StatusScreen from '../../../app/(tabs)/status';
import OverviewScreen from '../../../app/(tabs)/overview';
import { useDashboardStore } from '../../stores/dashboardStore';
import type { ContainerSummary, OverviewData } from '../../stores/dashboardStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));

function container(id: string, name: string): ContainerSummary {
  return {
    id,
    name,
    image: 'nginx:latest',
    state: 'running',
    status: 'Up 2 hours',
    health: null,
    composeProject: null,
    composeService: null,
    ports: [],
    networkMode: [],
  };
}

const overviewData: OverviewData = {
  serverName: 'test-server',
  platform: 'linux',
  system: {
    hostname: 'test-server',
    cpuPercent: 12,
    cpuCount: 4,
    memory: { total: 8e9, used: 4e9, free: 4e9, percent: 50 },
    disk: { total: 1e11, used: 5e10, free: 5e10, percent: 50 },
    load: { load1: 0.5, load5: 0.4, load15: 0.3 },
    uptimeSeconds: 3600,
  },
  containers: { total: 1, running: 1, stopped: 0, unhealthy: 0 },
  stacks: { total: 0, allHealthy: true },
  timestamp: '2026-12-10T10:00:00.000Z',
};

function answerByPath(answers: Record<string, unknown>) {
  mockApiFetch.mockImplementation((path: string) =>
    path in answers ? Promise.resolve(answers[path]) : Promise.reject(new Error(`no answer for ${path}`)),
  );
}

beforeEach(() => {
  mockApiFetch.mockReset();
  useDashboardStore.setState({ platform: 'linux', containers: [], stacks: [], services: [], overview: null });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('containers tab', () => {
  it('loads the containers once and lists them', async () => {
    answerByPath({ '/api/containers': { containers: [container('c1', 'web-app'), container('c2', 'db')] } });
    await render(<ContainersScreen />);
    expect(await screen.findByText('web-app')).toBeTruthy();
    expect(screen.getByText('db')).toBeTruthy();
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
  });

  it('shows the error when the containers cannot be loaded', async () => {
    mockApiFetch.mockRejectedValueOnce(new Error('Docker is not reachable'));
    await render(<ContainersScreen />);
    expect(await screen.findByText('Docker is not reachable')).toBeTruthy();
  });

  it('loads the Windows services on a Windows server', async () => {
    useDashboardStore.setState({ platform: 'windows' });
    answerByPath({
      '/api/services': {
        services: [{ name: 'Spooler', displayName: 'Print Spooler', status: 'running', startType: 'auto' }],
      },
    });
    await render(<ContainersScreen />);
    expect(await screen.findByText('Print Spooler')).toBeTruthy();
    expect(mockApiFetch).toHaveBeenCalledWith('/api/services');
  });
});

describe('status tab', () => {
  it('loads the endpoints and the certificates', async () => {
    answerByPath({
      '/api/endpoints': {
        endpoints: [{ name: 'Website', url: 'https://example.test', status: 200, expected: 200, healthy: true, responseTime: 42 }],
      },
      '/api/ssl': {
        certificates: [
          { domain: 'example.test', valid: true, daysRemaining: 60, expiresAt: '2027-02-08T00:00:00Z', issuer: 'Test CA' },
        ],
      },
    });
    await render(<StatusScreen />);
    expect(await screen.findByText('Website')).toBeTruthy();
    expect(screen.getByText('example.test')).toBeTruthy();
    expect(screen.getByText('60d')).toBeTruthy();
  });
});

describe('overview tab', () => {
  // Fake timers in every overview test: if a change left the 30-second interval
  // running after the tab closes, a real timer would keep Jest from exiting.
  beforeEach(() => {
    jest.useFakeTimers();
  });

  const linuxAnswers = {
    '/api/overview': overviewData,
    '/api/containers': { containers: [container('c1', 'web-app')] },
    '/api/stacks': { stacks: [] },
  };

  it('loads the overview, then the containers and stacks', async () => {
    answerByPath(linuxAnswers);
    await render(<OverviewScreen />);
    expect(await screen.findByText('4 cores')).toBeTruthy();
    expect(mockApiFetch.mock.calls.map((c) => c[0])).toEqual(['/api/overview', '/api/containers', '/api/stacks']);
    expect(useDashboardStore.getState().containers.map((c) => c.name)).toEqual(['web-app']);
  });

  it('loads again every 30 seconds, and stops once the tab is gone', async () => {
    answerByPath(linuxAnswers);
    const view = await render(<OverviewScreen />);
    await act(async () => {});
    const overviewCalls = () => mockApiFetch.mock.calls.filter((c) => c[0] === '/api/overview').length;
    expect(overviewCalls()).toBe(1);

    await act(async () => jest.advanceTimersByTime(30000));
    expect(overviewCalls()).toBe(2);

    await view.unmount();
    await act(async () => jest.advanceTimersByTime(60000));
    expect(overviewCalls()).toBe(2);
  });

  it('shows the error when the overview cannot be loaded', async () => {
    mockApiFetch.mockRejectedValue(new Error('Server unreachable'));
    await render(<OverviewScreen />);
    expect(await screen.findByText('Server unreachable')).toBeTruthy();
  });
});
