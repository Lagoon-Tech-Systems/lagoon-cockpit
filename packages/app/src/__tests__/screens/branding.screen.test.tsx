import { render, screen } from '@testing-library/react-native';
import BrandingScreen from '../../../app/manage/branding';
import BrandingDetailScreen from '../../../app/manage/branding-detail';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'b1' }),
  useRouter: () => mockRouter,
  Stack: { Screen: () => null },
}));

const ENT = '/api/ext/cockpit-enterprise';

// The shapes the branding extension answers with. They are pinned on the API side
// by packages/api/__tests__/branding-contract.test.js: change a field there and here.
const BRAND = {
  id: 'b1',
  name: 'Night',
  primary_color: '#112233',
  secondary_color: '#1e40af',
  accent_color: '#3b82f6',
  logo_url: null,
  favicon_url: null,
  is_active: 1,
};

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['white_label'], isLoaded: true });
  mockApiFetch.mockReset();
});

describe('branding list', () => {
  it('lists the themes and marks the active one', async () => {
    mockApiFetch.mockResolvedValue({ brands: [BRAND, { ...BRAND, id: 'b2', name: 'Day', is_active: 0 }] });
    await render(<BrandingScreen />);

    await screen.findByText('Night');
    expect(screen.getByText('Day')).toBeTruthy();
    expect(screen.getAllByText('Active')).toHaveLength(1);
    expect(mockApiFetch).toHaveBeenCalledWith(`${ENT}/branding`);
  });
});

describe('branding detail', () => {
  it('marks the active theme and does not offer to activate it', async () => {
    mockApiFetch.mockResolvedValue(BRAND);
    await render(<BrandingDetailScreen />);

    await screen.findByText('Active');
    expect(screen.queryByText('Set as Active Theme')).toBeNull();
  });

  it('offers to activate an inactive theme', async () => {
    mockApiFetch.mockResolvedValue({ ...BRAND, is_active: 0 });
    await render(<BrandingDetailScreen />);

    await screen.findByText('Set as Active Theme');
    expect(screen.getByText('Inactive')).toBeTruthy();
  });
});
