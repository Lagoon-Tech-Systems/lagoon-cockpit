import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import SlaListScreen from '../../../app/manage/sla';
import SlaCreateScreen from '../../../app/manage/sla-create';
import SlaDetailScreen from '../../../app/manage/sla-detail';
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

// The shapes the SLA extension answers with. They are pinned on the API side
// by packages/api/__tests__/sla-contract.test.js: change a field there and here.
const DEFINITION = {
  id: 's1',
  name: 'API uptime',
  description: 'Public API',
  target_uptime: 99.9,
  period_type: 'monthly',
  monitor_ids: ['m1', 'm2'],
  created_at: '2026-10-01 09:00:00',
  updated_at: '2026-10-01 09:00:00',
};
// November at 99.9 %: 43.2 minutes of budget, 8.64 of them used, a fifth of what the target allows.
const PERIOD = {
  id: 'p1',
  sla_id: 's1',
  period_start: '2026-11-01 00:00:00',
  period_end: '2026-11-30 23:59:59',
  total_minutes: 43200,
  downtime_minutes: 8.64,
  uptime_percentage: 99.98,
  error_budget_minutes: 43.2,
  error_budget_remaining: 34.56,
  breached: 0,
};
const BUDGET = {
  total_budget_minutes: 43.2,
  used_minutes: 8.64,
  remaining_minutes: 34.56,
  remaining_percentage: 80,
  is_breached: false,
  burn_rate: 0.2,
};
const BREACH = {
  id: 'b1',
  sla_id: 's1',
  period_id: 'p0',
  breached_at: '2026-10-20 14:00:00',
  downtime_minutes: 90,
  target_uptime: 99.9,
  actual_uptime: 99.2,
  notified: 1,
  created_at: '2026-10-20 14:00:00',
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
  useLicenseStore.setState({ edition: 'pro', features: ['sla'], isLoaded: true });
  mockParams = {};
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
});

describe('SLA list', () => {
  it('shows the current uptime and the budget used of each definition', async () => {
    answer({
      [`${PRO}/sla/definitions`]: { definitions: [DEFINITION] },
      [`${PRO}/sla/definitions/s1`]: { definition: DEFINITION, current_period: PERIOD },
    });
    await render(<SlaListScreen />);

    await screen.findByText('API uptime');
    await screen.findByText('99.98%');
    expect(screen.getByText('20.0% used')).toBeTruthy();
  });
});

describe('SLA create', () => {
  it('sends the monitors as a monitor_ids array', async () => {
    mockApiFetch.mockResolvedValue({ definition: DEFINITION });
    await render(<SlaCreateScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Production API Uptime'), 'API uptime');
    await fireEvent.changeText(screen.getByPlaceholderText('99.9'), '99.9');
    await fireEvent.press(screen.getByText('Monthly'));
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. monitor UUID'), 'm1, m2');
    await fireEvent.press(screen.getByText('Create SLA'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('POST')).toEqual({
      name: 'API uptime',
      target_uptime: 99.9,
      period_type: 'monthly',
      monitor_ids: ['m1', 'm2'],
    });
  });

  it('fills the form from the definition it edits', async () => {
    mockParams = { id: 's1' };
    answer({ [`${PRO}/sla/definitions/s1`]: { definition: DEFINITION, current_period: PERIOD } });
    await render(<SlaCreateScreen />);

    await screen.findByDisplayValue('API uptime');
    expect(screen.getByDisplayValue('Public API')).toBeTruthy();
    expect(screen.getByDisplayValue('99.9')).toBeTruthy();
    expect(screen.getByDisplayValue('m1, m2')).toBeTruthy();
  });
});

describe('SLA detail', () => {
  it('shows the budget, the burn rate, and a breach', async () => {
    mockParams = { id: 's1' };
    answer({
      [`${PRO}/sla/definitions/s1`]: { definition: DEFINITION, current_period: PERIOD },
      [`${PRO}/sla/definitions/s1/budget`]: BUDGET,
      [`${PRO}/sla/definitions/s1/breaches`]: { breaches: [BREACH], limit: 50, offset: 0 },
    });
    await render(<SlaDetailScreen />);

    await screen.findByText('API uptime');
    expect(screen.getByText('35 min')).toBeTruthy();
    expect(screen.getByText('9 min of 43 min used (20.0%)')).toBeTruthy();
    expect(screen.getByText('0.20x — Normal')).toBeTruthy();
    expect(screen.getByText('99.98%')).toBeTruthy();
    expect(screen.getByText('1h 30m')).toBeTruthy();
    expect(screen.getByText('99.2% uptime against a 99.9% target')).toBeTruthy();
  });

  it('shows a budget that is overspent as over budget, not as under a minute left', async () => {
    mockParams = { id: 's1' };
    answer({
      [`${PRO}/sla/definitions/s1`]: { definition: DEFINITION, current_period: PERIOD },
      [`${PRO}/sla/definitions/s1/budget`]: {
        ...BUDGET,
        used_minutes: 443.2,
        remaining_minutes: -400,
        remaining_percentage: -925.93,
        is_breached: true,
        burn_rate: 10.26,
      },
      [`${PRO}/sla/definitions/s1/breaches`]: { breaches: [], limit: 50, offset: 0 },
    });
    await render(<SlaDetailScreen />);

    await screen.findByText('API uptime');
    expect(screen.getByText('6h 40m')).toBeTruthy();
    expect(screen.getByText('Over budget')).toBeTruthy();
    expect(screen.queryByText('Remaining')).toBeNull();
  });

  it('reads the period dates and a breach time as UTC', async () => {
    mockParams = { id: 's1' };
    answer({
      [`${PRO}/sla/definitions/s1`]: { definition: DEFINITION, current_period: PERIOD },
      [`${PRO}/sla/definitions/s1/budget`]: BUDGET,
      [`${PRO}/sla/definitions/s1/breaches`]: { breaches: [BREACH], limit: 50, offset: 0 },
    });
    await render(<SlaDetailScreen />);

    const day = (utc: string) =>
      new Date(utc).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const minute = (utc: string) =>
      new Date(utc).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    expect(await screen.findByText(`${day('2026-11-01T00:00:00Z')} — ${day('2026-11-30T23:59:59Z')}`)).toBeTruthy();
    expect(screen.getByText(minute('2026-10-20T14:00:00Z'))).toBeTruthy();
  });
});
