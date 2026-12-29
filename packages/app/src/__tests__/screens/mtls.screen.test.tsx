import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import MtlsScreen from '../../../app/manage/mtls';
import MtlsCreateScreen from '../../../app/manage/mtls-create';
import MtlsDetailScreen from '../../../app/manage/mtls-detail';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'a1' }),
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

const ENT = '/api/ext/cockpit-enterprise';
const PEM = '-----BEGIN CERTIFICATE-----\nb25l\n-----END CERTIFICATE-----';

// The shapes the mTLS extension answers with. They are pinned on the API side
// by packages/api/__tests__/mtls-contract.test.js: change a field there and here.
const AGENT = {
  id: 'a1',
  hostname: 'worker-01',
  description: null,
  cert_fingerprint: 'ab'.repeat(32),
  cert_subject: 'CN=worker-01',
  ca_id: null,
  ca_name: null,
  enabled: 1,
  last_seen_at: null,
  last_ip: null,
  tags: '[]',
  created_at: '2026-12-10 10:00:00',
};
const CA = {
  id: 'ca1',
  name: 'Root authority',
  fingerprint: 'cd'.repeat(32),
  subject: 'CN=Root',
  enabled: 1,
  created_by: 'u1',
  created_at: '2026-12-10 10:00:00',
};

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['mtls'], isLoaded: true });
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('mtls create', () => {
  it('registers the agent under the hostname the API reads', async () => {
    mockApiFetch.mockResolvedValue({ id: 'a1', hostname: 'worker-01', fingerprint: 'ab', enabled: true });
    await render(<MtlsCreateScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. production-worker-01'), 'worker-01');
    await fireEvent.changeText(screen.getByPlaceholderText(/BEGIN CERTIFICATE/), PEM);
    await fireEvent.press(screen.getByText('Register Agent'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(JSON.parse(mockApiFetch.mock.calls[0][1].body)).toEqual({ hostname: 'worker-01', certificate: PEM });
  });
});

describe('mtls list', () => {
  beforeEach(() => {
    mockApiFetch.mockImplementation((path: string) =>
      Promise.resolve(path === `${ENT}/mtls/ca` ? { cas: [CA] } : { agents: [AGENT] }),
    );
  });

  it('names each authority and claims no expiry the API does not send', async () => {
    await render(<MtlsScreen />);

    await screen.findByText('Root authority');
    expect(screen.getByText('CN=Root')).toBeTruthy();
    expect(screen.queryByText('VALID')).toBeNull();
    expect(screen.queryByText(/Expires/)).toBeNull();
  });

  it('shows each agent by hostname and fingerprint', async () => {
    await render(<MtlsScreen />);

    await fireEvent.press(await screen.findByText('Agents (1)'));

    expect(screen.getByText('worker-01')).toBeTruthy();
    expect(screen.getByText(AGENT.cert_fingerprint)).toBeTruthy();
    expect(screen.getByText('Enabled')).toBeTruthy();
  });
});

describe('mtls detail', () => {
  it('reads the stored time as UTC', async () => {
    mockApiFetch.mockResolvedValue(AGENT);
    await render(<MtlsDetailScreen />);

    const utc = new Date('2026-12-10T10:00:00Z').toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(await screen.findByText(utc)).toBeTruthy();
  });

  it('shows the hostname and fingerprint of the agent', async () => {
    mockApiFetch.mockResolvedValue(AGENT);
    await render(<MtlsDetailScreen />);

    await screen.findAllByText('worker-01');
    expect(screen.getByText(AGENT.cert_fingerprint)).toBeTruthy();
    expect(screen.getByText('Disable')).toBeTruthy();
  });
});
