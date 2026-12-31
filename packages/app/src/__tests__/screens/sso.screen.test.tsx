import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import SsoScreen from '../../../app/manage/sso';
import SsoCreateScreen from '../../../app/manage/sso-create';
import SsoDetailScreen from '../../../app/manage/sso-detail';
import { useLicenseStore } from '../../edition/LicenseStore';
import { useServerStore } from '../../stores/serverStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

let mockParams: { id?: string } = {};
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

const ENT = '/api/ext/cockpit-enterprise';
const PEM = '-----BEGIN CERTIFICATE-----\nb25l\n-----END CERTIFICATE-----';

// The shapes the SSO extension answers with. They are pinned on the API side by
// packages/api/__tests__/sso-contract.test.js: change a field there and here.
const PROVIDER = {
  id: 'p1',
  name: 'Corp',
  entity_id: 'https://idp.example.com/entity',
  sso_url: 'https://idp.example.com/sso',
  slo_url: 'https://idp.example.com/slo',
  binding: 'HTTP-Redirect',
  name_id_format: 'urn:oasis:names:tc:SAML:2.0:nameid-format:persistent',
  attribute_mapping: '{"email":"mail"}',
  auto_provision: 1,
  default_role: 'admin',
  enabled: 1,
};
const SESSION = {
  id: 's1',
  user_id: 'a@example.com',
  name_id: 'a@example.com',
  ip_address: '10.0.0.5',
  created_at: '2026-12-10 10:00:00',
  expires_at: '2026-12-10T18:00:00.000Z',
  provider_name: 'Corp',
};

function sentBody(method: string) {
  const call = mockApiFetch.mock.calls.find(([, options]) => options?.method === method);
  return JSON.parse(call[1].body);
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['sso_saml'], isLoaded: true });
  useServerStore.setState({ getActiveUrl: () => 'https://cockpit.example.com' });
  mockParams = {};
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
});

describe('sso list', () => {
  it('lists providers without claiming a type or session count', async () => {
    mockApiFetch.mockResolvedValue({ providers: [PROVIDER], total: 1 });
    await render(<SsoScreen />);

    await screen.findByText('Corp');
    expect(screen.getByText('Enabled')).toBeTruthy();
    expect(screen.queryByText(/session/)).toBeNull();
  });
});

describe('sso form', () => {
  it('offers SAML only and sends what the API requires', async () => {
    mockApiFetch.mockResolvedValue({ id: 'p1' });
    await render(<SsoCreateScreen />);

    expect(screen.queryByText('OIDC')).toBeNull();
    expect(screen.queryByText('Redirect URI')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Okta, Azure AD, Google Workspace'), 'Corp');
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. https://idp.example.com/metadata'), PROVIDER.entity_id);
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. https://idp.example.com/sso'), PROVIDER.sso_url);
    await fireEvent.changeText(screen.getByPlaceholderText(/BEGIN CERTIFICATE/), PEM);
    await fireEvent.press(screen.getByText('Add Provider'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('POST')).toEqual({
      name: 'Corp',
      entity_id: PROVIDER.entity_id,
      sso_url: PROVIDER.sso_url,
      certificate: PEM,
    });
  });

  it('asks for the certificate again on edit and keeps the settings it does not show', async () => {
    mockParams = { id: 'p1' };
    mockApiFetch.mockResolvedValue(PROVIDER);
    await render(<SsoCreateScreen />);

    await screen.findByDisplayValue('Corp');
    expect(screen.getByText(/paste it again/)).toBeTruthy();
    await fireEvent.changeText(screen.getByPlaceholderText(/BEGIN CERTIFICATE/), PEM);
    await fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('PUT')).toMatchObject({
      certificate: PEM,
      slo_url: PROVIDER.slo_url,
      binding: 'HTTP-Redirect',
      name_id_format: PROVIDER.name_id_format,
      attribute_mapping: { email: 'mail' },
      auto_provision: 1,
      default_role: 'admin',
    });
  });
});

describe('sso detail', () => {
  it('shows the metadata address and each session with its user and expiry', async () => {
    mockParams = { id: 'p1' };
    mockApiFetch.mockImplementation((path: string) => {
      if (path === `${ENT}/sso/providers/p1`) return Promise.resolve(PROVIDER);
      if (path === `${ENT}/sso/sessions`) return Promise.resolve({ sessions: [SESSION], total: 1 });
      return Promise.reject(new Error(`no answer for ${path}`));
    });
    await render(<SsoDetailScreen />);

    await screen.findByText('a@example.com');
    expect(screen.getByText('https://cockpit.example.com/api/ext/cockpit-enterprise/sso/metadata')).toBeTruthy();
    expect(screen.getByText(/^Expires Dec 10/)).toBeTruthy();
    expect(screen.getByText('via Corp')).toBeTruthy();
  });
});
