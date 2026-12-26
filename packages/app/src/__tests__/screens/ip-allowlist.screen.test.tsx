import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import IpAllowlistCreateScreen from '../../../app/manage/ip-allowlist-create';
import IpAllowlistEditScreen from '../../../app/manage/ip-allowlist-edit';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'ip1' }),
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

// The shape the IP allowlist extension answers with. It is pinned on the API side
// by packages/api/__tests__/ip-allowlist-contract.test.js: change a field there
// and here.
const RULE = {
  id: 'ip1',
  cidr: '10.1.0.0/16',
  label: 'Office',
  scope: 'user',
  scope_id: '7',
  enabled: 1,
  expires_at: '2999-01-01',
  created_by: '1',
  created_at: '2026-12-10 10:00:00',
  updated_at: '2026-12-10 10:00:00',
};

function sentBody(method: string) {
  const call = mockApiFetch.mock.calls.find(([, options]) => options?.method === method);
  return JSON.parse(call[1].body);
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['ip_allowlist'], isLoaded: true });
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
});

describe('ip allowlist rule form', () => {
  it('offers only what the server stores when creating', async () => {
    mockApiFetch.mockResolvedValue({ id: 'ip1' });
    await render(<IpAllowlistCreateScreen />);

    expect(screen.queryByText('Description')).toBeNull();
    expect(screen.queryByText('Enabled')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. 192.168.1.0/24'), '10.1.0.0/16');
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Office VPN, Production cluster'), 'Office');
    await fireEvent.press(screen.getByText('Add Rule'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('POST')).toEqual({ cidr: '10.1.0.0/16', label: 'Office' });
  });

  it('saves a label with the range, and keeps the scope and expiry', async () => {
    mockApiFetch.mockResolvedValue(RULE);
    await render(<IpAllowlistEditScreen />);

    await fireEvent.changeText(await screen.findByDisplayValue('Office'), 'Lab');
    expect(screen.queryByText('Description')).toBeNull();
    expect(screen.queryByText('Enabled')).toBeNull();
    await fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('PUT')).toEqual({
      cidr: '10.1.0.0/16',
      label: 'Lab',
      scope: 'user',
      scope_id: '7',
      expires_at: '2999-01-01',
    });
  });
});
