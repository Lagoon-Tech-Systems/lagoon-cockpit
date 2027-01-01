import type { ComponentType } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import BrandingDetailScreen from '../../../app/manage/branding-detail';
import ComplianceDetailScreen from '../../../app/manage/compliance-detail';
import IncidentDetailScreen from '../../../app/manage/incident-detail';
import IpAllowlistDetailScreen from '../../../app/manage/ip-allowlist-detail';
import IpAllowlistEditScreen from '../../../app/manage/ip-allowlist-edit';
import MtlsDetailScreen from '../../../app/manage/mtls-detail';
import RolesDetailScreen from '../../../app/manage/roles-detail';
import SlaDetailScreen from '../../../app/manage/sla-detail';
import SsoDetailScreen from '../../../app/manage/sso-detail';
import StatusPageDetailScreen from '../../../app/manage/status-page-detail';
import UptimeDetailScreen from '../../../app/manage/uptime-detail';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

let mockId = '1';
// One router for every render, as in the app: a new one each time would make the
// screens that depend on it load again on every render.
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

// Every screen here is a paid feature. The license store grants the features
// they gate on, so the screens pass their real FeatureGate.
const FEATURES = [
  'compliance_logging',
  'custom_roles',
  'incidents',
  'ip_allowlist',
  'mtls',
  'sla',
  'sso_saml',
  'status_pages',
  'uptime_monitoring',
  'white_label',
];

const ENT = '/api/ext/cockpit-enterprise';
const PRO = '/api/ext/cockpit-pro';
const CREATED = '2026-12-10T10:00:00Z';

// Each screen: the answers for the item a route id names, marked with a word
// (ALPHA or BRAVO) that the screen shows somewhere once that item has loaded.
type Answers = Record<string, unknown>;
interface ScreenCase {
  name: string;
  Screen: ComponentType;
  answers: (id: string, word: string) => Answers;
  shared?: Answers;
}

const cases: ScreenCase[] = [
  {
    name: 'branding theme',
    Screen: BrandingDetailScreen,
    answers: (id, w) => ({
      [`${ENT}/branding/${id}`]: { id, name: `${w} theme`, is_active: 1, primary_color: '#111111' },
    }),
  },
  {
    name: 'compliance log entry',
    Screen: ComplianceDetailScreen,
    answers: (id, w) => ({
      [`${ENT}/compliance/logs/${id}`]: {
        id,
        action: `${w}_login`,
        actor_id: `${w} actor`,
        severity: 'info',
        timestamp: '2026-12-10 10:00:00.000',
        detail: `${w} message`,
        metadata: '{}',
      },
    }),
  },
  {
    name: 'incident',
    Screen: IncidentDetailScreen,
    answers: (id, w) => ({
      [`${PRO}/incidents/${id}`]: {
        id,
        title: `${w} outage`,
        severity: 'high',
        status: 'open',
        commander: null,
        description: null,
        created_at: CREATED,
        resolved_at: null,
        timeline: [],
      },
    }),
  },
  {
    name: 'IP allowlist rule',
    Screen: IpAllowlistDetailScreen,
    answers: (id, w) => ({
      [`${ENT}/ip-allowlist/rules/${id}`]: {
        id,
        cidr: '10.0.0.0/8',
        label: `${w} office`,
        scope: 'global',
        scope_id: null,
        expires_at: null,
        enabled: 1,
        created_at: CREATED,
      },
    }),
  },
  {
    name: 'IP allowlist rule form',
    Screen: IpAllowlistEditScreen,
    answers: (id, w) => ({
      [`${ENT}/ip-allowlist/rules/${id}`]: {
        id,
        cidr: '10.0.0.0/8',
        label: `${w} office`,
        scope: 'global',
        scope_id: null,
        expires_at: null,
        enabled: 1,
        created_at: CREATED,
      },
    }),
  },
  {
    name: 'mTLS agent',
    Screen: MtlsDetailScreen,
    answers: (id, w) => ({
      [`${ENT}/mtls/agents/${id}`]: {
        id,
        hostname: `${w} agent`,
        cert_fingerprint: 'ab12',
        enabled: 1,
        last_seen_at: null,
        created_at: CREATED,
      },
    }),
  },
  {
    name: 'role',
    Screen: RolesDetailScreen,
    answers: (id, w) => ({
      [`${ENT}/roles/${id}`]: { id, name: `${w} role`, is_system: 0, permissions: {} },
      [`${ENT}/roles/${id}/users`]: { users: [] },
    }),
  },
  {
    name: 'SLA',
    Screen: SlaDetailScreen,
    answers: (id, w) => ({
      [`${PRO}/sla/definitions/${id}`]: {
        definition: {
          id,
          name: `${w} sla`,
          target_uptime: 99.9,
          period_type: 'monthly',
          monitor_ids: [],
          description: null,
        },
        current_period: {
          period_start: '2026-12-01 00:00:00',
          period_end: '2026-12-31 23:59:59',
          total_minutes: 44640,
          uptime_percentage: 99.95,
        },
      },
      [`${PRO}/sla/definitions/${id}/budget`]: {
        total_budget_minutes: 43,
        used_minutes: 10,
        remaining_minutes: 33,
        remaining_percentage: 76.74,
        is_breached: false,
        burn_rate: 0.23,
      },
      [`${PRO}/sla/definitions/${id}/breaches`]: { breaches: [], limit: 50, offset: 0 },
    }),
  },
  {
    name: 'SSO provider',
    Screen: SsoDetailScreen,
    answers: (id, w) => ({
      [`${ENT}/sso/providers/${id}`]: {
        id,
        name: `${w} idp`,
        entity_id: 'https://idp.example.test/entity',
        sso_url: 'https://idp.example.test/sso',
        enabled: 1,
      },
    }),
    shared: {
      [`${ENT}/sso/sessions`]: { sessions: [] },
    },
  },
  {
    name: 'status page',
    Screen: StatusPageDetailScreen,
    answers: (id, w) => ({
      [`${PRO}/status-pages/${id}`]: {
        id,
        name: `${w} page`,
        slug: `page-${id}`,
        description: null,
        custom_domain: null,
        is_public: true,
        components: [],
      },
    }),
  },
  {
    name: 'uptime monitor',
    Screen: UptimeDetailScreen,
    answers: (id, w) => ({
      [`${PRO}/uptime/monitors/${id}`]: {
        monitor: {
          id,
          name: `${w} monitor`,
          type: 'http',
          url: 'https://app.example.test',
          interval_seconds: 60,
          enabled: 1,
          created_at: CREATED,
        },
      },
      [`${PRO}/uptime/monitors/${id}/stats`]: {
        stats: {
          '24h': { uptime_percent: 99, avg_response_time_ms: 100, total_checks: 10, total_downtime_seconds: 0 },
          '7d': { uptime_percent: 99, avg_response_time_ms: 100, total_checks: 10, total_downtime_seconds: 0 },
          '30d': { uptime_percent: 99, avg_response_time_ms: 100, total_checks: 10, total_downtime_seconds: 0 },
        },
      },
      [`${PRO}/uptime/monitors/${id}/checks?limit=20`]: { checks: [] },
    }),
  },
];

// The answer for each path: a promise the test holds, or a value given at once.
let pending: Record<string, Promise<unknown>>;

function answerNow(answers: Answers) {
  for (const [path, value] of Object.entries(answers)) pending[path] = Promise.resolve(value);
}

function answerLater(answers: Answers) {
  const resolvers: (() => void)[] = [];
  for (const [path, value] of Object.entries(answers)) {
    pending[path] = new Promise((resolve) => resolvers.push(() => resolve(value)));
  }
  return () => resolvers.forEach((r) => r());
}

// Shown as text, or as the value of a form field.
function shows(word: string) {
  const re = new RegExp(word);
  return screen.queryAllByText(re).length + screen.queryAllByDisplayValue(re).length > 0;
}

async function waitToShow(word: string) {
  await waitFor(() => expect(shows(word)).toBe(true));
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: FEATURES, isLoaded: true });
  mockId = '1';
  pending = {};
  mockApiFetch.mockReset();
  mockApiFetch.mockImplementation((path: string) => {
    const answer = pending[path];
    if (answer) return answer;
    return Promise.reject(new Error(`no answer for ${path}`));
  });
});

describe.each(cases)('$name screen', ({ Screen, answers, shared }) => {
  beforeEach(() => {
    if (shared) answerNow(shared);
  });

  it('loads the item the route names', async () => {
    answerNow(answers('1', 'ALPHA'));
    await render(<Screen />);
    await waitToShow('ALPHA');
  });

  it('keeps the item the route names when an earlier answer arrives late', async () => {
    const answerFirst = answerLater(answers('1', 'ALPHA'));
    answerNow(answers('2', 'BRAVO'));
    const view = await render(<Screen />);

    mockId = '2';
    await view.rerender(<Screen />);
    await waitToShow('BRAVO');

    await act(async () => answerFirst());
    expect(shows('ALPHA')).toBe(false);
    expect(shows('BRAVO')).toBe(true);
  });

  it('hides the previous item while the next one the route names loads', async () => {
    answerNow(answers('1', 'ALPHA'));
    const answerSecond = answerLater(answers('2', 'BRAVO'));
    const view = await render(<Screen />);
    await waitToShow('ALPHA');

    mockId = '2';
    await view.rerender(<Screen />);
    expect(shows('ALPHA')).toBe(false);

    await act(async () => answerSecond());
    await waitToShow('BRAVO');
  });
});
