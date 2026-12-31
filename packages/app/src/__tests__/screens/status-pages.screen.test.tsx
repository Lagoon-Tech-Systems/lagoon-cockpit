import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import StatusPageCreateScreen from '../../../app/manage/status-page-create';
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

// The shapes the status pages extension answers with. They are pinned on the API
// side by packages/api/__tests__/status-pages-contract.test.js: change a field
// there and here.
const PAGE = {
  id: 'sp1',
  name: 'Services',
  slug: 'services-1a2b3c4d',
  description: 'Old',
  custom_domain: 'status.example.com',
  is_public: 1,
  components: [],
  active_incidents: [],
};

function sentBody(method: string) {
  const call = mockApiFetch.mock.calls.find(([, options]) => options?.method === method);
  return JSON.parse(call[1].body);
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'pro', features: ['status_pages'], isLoaded: true });
  mockParams = {};
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
  mockRouter.replace.mockReset();
});

describe('status page form', () => {
  it('asks for no address and opens the new page, which shows the server\'s', async () => {
    mockApiFetch.mockResolvedValue({ id: 'sp1', name: 'Services', slug: 'services-1a2b3c4d' });
    await render(<StatusPageCreateScreen />);

    expect(screen.queryByText('Slug *')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Production Services'), 'Services');
    await fireEvent.press(screen.getByText('Create Status Page'));

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/manage/status-page-detail?id=sp1'));
    expect(sentBody('POST')).toEqual({ name: 'Services', description: null, custom_domain: null, is_public: true });
  });

  it('shows the address of the page it edits and sends a cleared field', async () => {
    mockParams = { id: 'sp1' };
    mockApiFetch.mockResolvedValue(PAGE);
    await render(<StatusPageCreateScreen />);

    await screen.findByText('/services-1a2b3c4d');
    await fireEvent.changeText(screen.getByDisplayValue('Old'), '');
    await fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('PUT')).toEqual({
      name: 'Services',
      description: null,
      custom_domain: 'status.example.com',
      is_public: true,
    });
  });
});
