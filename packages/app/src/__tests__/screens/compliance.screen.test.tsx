import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ComplianceScreen from '../../../app/manage/compliance';
import ComplianceConfigScreen from '../../../app/manage/compliance-config';
import ComplianceDetailScreen from '../../../app/manage/compliance-detail';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: '4' }),
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

const ENT = '/api/ext/cockpit-enterprise';

// The shapes the compliance extension answers with. They are pinned on the API
// side by packages/api/__tests__/compliance-contract.test.js: change a field
// there and here.
const ENTRY = {
  id: 4,
  event_id: 'e4',
  timestamp: '2026-12-10 10:00:00.000',
  category: 'security',
  severity: 'warning',
  actor_id: 'u1',
  actor_type: 'user',
  actor_ip: '10.0.0.5',
  actor_user_agent: 'app',
  action: 'user.login',
  resource_type: null,
  resource_id: null,
  detail: 'From the office',
  outcome: 'success',
  metadata: '{}',
  previous_hash: null,
  entry_hash: 'ab'.repeat(32),
};
const STATS = {
  total_entries: 41,
  last_24h: 2,
  by_severity: [
    { severity: 'info', count: 30 },
    { severity: 'warning', count: 8 },
    { severity: 'critical', count: 3 },
  ],
};
const CONFIG = {
  config: { enabled: 'true', retention_days: '365', hash_algorithm: 'sha256', log_api_reads: 'false', export_format: 'json' },
};

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['compliance_logging'], isLoaded: true });
  mockApiFetch.mockReset();
  jest.spyOn(Alert, 'alert').mockClear().mockImplementation(() => {});
});

describe('compliance log', () => {
  it('shows each entry with its action and actor, and the real counts', async () => {
    mockApiFetch.mockImplementation((path: string) =>
      Promise.resolve(path === `${ENT}/compliance/stats` ? STATS : { logs: [ENTRY], total: 1 }),
    );
    await render(<ComplianceScreen />);

    await screen.findByText('user.login');
    expect(screen.getByText('u1')).toBeTruthy();
    for (const count of ['41', '8', '3']) expect(screen.getByText(count)).toBeTruthy();
  });

  it('opens an entry with its action, actor, detail, address and hash', async () => {
    mockApiFetch.mockResolvedValue({ ...ENTRY, chain_valid: true });
    await render(<ComplianceDetailScreen />);

    await screen.findByText('From the office');
    for (const text of ['u1', '10.0.0.5', ENTRY.entry_hash, 'Chain Valid']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.queryByText('Metadata')).toBeNull();
  });
});

describe('compliance settings', () => {
  beforeEach(() => {
    mockApiFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path === `${ENT}/compliance/verify-chain`
          ? { verified: true, entries_checked: 42, range: { from: 1, to: 42 }, message: 'Hash chain integrity verified' }
          : CONFIG,
      ),
    );
  });

  it('shows the retention the API has and sends only what changed', async () => {
    await render(<ComplianceConfigScreen />);

    await screen.findByText('365 days');
    expect(screen.queryByText('Auto-Export')).toBeNull();
    expect(screen.queryByText('Chain Verification')).toBeNull();
    await fireEvent.press(screen.getByText('90d'));

    await waitFor(() =>
      expect(mockApiFetch).toHaveBeenCalledWith(`${ENT}/compliance/config`, {
        method: 'PUT',
        body: JSON.stringify({ retention_days: 90 }),
      }),
    );
  });

  it('reports a chain that verifies as verified', async () => {
    await render(<ComplianceConfigScreen />);

    await fireEvent.press(await screen.findByText('Verify Chain Integrity'));

    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Chain Verified', '42 entries checked.'));
  });

  /** The server checks one part of the chain per call: 10,000 entries, then the 250 that are left. */
  function chainInTwoParts(second: object) {
    mockApiFetch.mockImplementation((path: string, init?: { body?: string }) => {
      if (path !== `${ENT}/compliance/verify-chain`) return Promise.resolve(CONFIG);
      const { from } = JSON.parse(init?.body ?? '{}');
      return Promise.resolve(
        from === 1
          ? { verified: true, entries_checked: 10000, range: { from: 1, to: 10000 }, message: 'Hash chain integrity verified' }
          : second,
      );
    });
  }

  it('checks the whole chain, not only its first part', async () => {
    chainInTwoParts({ verified: true, entries_checked: 250, range: { from: 10001, to: 10250 }, message: 'Hash chain integrity verified' });
    await render(<ComplianceConfigScreen />);

    await fireEvent.press(await screen.findByText('Verify Chain Integrity'));

    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Chain Verified', '10250 entries checked.'));
  });

  it('reports a break found after the first part', async () => {
    chainInTwoParts({
      verified: false,
      entries_checked: 250,
      broken_at_id: 10007,
      message: 'Hash chain broken at entry ID 10007. Entry hash mismatch (possible data tampering)',
    });
    await render(<ComplianceConfigScreen />);

    await fireEvent.press(await screen.findByText('Verify Chain Integrity'));

    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith(
        'Chain Invalid',
        'Hash chain broken at entry ID 10007. Entry hash mismatch (possible data tampering)',
      ),
    );
  });
});
