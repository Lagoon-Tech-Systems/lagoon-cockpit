import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import RolesScreen from '../../../app/manage/roles';
import RolesCreateScreen from '../../../app/manage/roles-create';
import RolesDetailScreen from '../../../app/manage/roles-detail';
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

const ENT = '/api/ext/cockpit-enterprise';

// The shapes the custom roles extension answers with. They are pinned on the API
// side by packages/api/__tests__/custom-roles-contract.test.js: change a field
// there and here.
const ROLE = {
  id: 'r1',
  name: 'Operator',
  description: null,
  is_system: 0,
  priority: 0,
  // `sso: read` has no checkbox in the form: saving must keep it.
  permissions: { containers: ['execute', 'read'], alerts: ['create', 'delete', 'update'], sso: ['read'] },
  user_count: 1,
};
const USERS = { users: [{ user_id: '7', assigned_by: '1', assigned_at: '2026-12-10 10:00:00' }] };

function answer(answers: Record<string, unknown>) {
  mockApiFetch.mockImplementation((path: string) =>
    path in answers ? Promise.resolve(answers[path]) : Promise.reject(new Error(`no answer for ${path}`)),
  );
}

function sentBody(method: string) {
  const call = mockApiFetch.mock.calls.find(([, options]) => options?.method === method);
  return JSON.parse(call[1].body);
}

function sorted(permissions: { resource: string; actions: string[] }[]) {
  return permissions.flatMap((p) => p.actions.map((a) => `${p.resource}:${a}`)).sort();
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['custom_roles'], isLoaded: true });
  mockParams = {};
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
});

describe('role form', () => {
  it('sends the ticked permissions as resources and actions', async () => {
    mockApiFetch.mockResolvedValue(ROLE);
    await render(<RolesCreateScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Viewer, Operator, DevOps Lead'), 'Operator');
    await fireEvent.press(screen.getByText('View containers'));
    await fireEvent.press(screen.getByText('Start/stop/restart containers'));
    await fireEvent.press(screen.getByText('View user list'));
    await fireEvent.press(screen.getByText('Create Role'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sorted(sentBody('POST').permissions)).toEqual(['containers:execute', 'containers:read', 'users:read']);
    expect(screen.queryByText('View metrics and dashboards')).toBeNull();
  });

  it('reopens a role with its permissions and keeps them all on save', async () => {
    mockParams = { id: 'r1' };
    mockApiFetch.mockResolvedValue(ROLE);
    await render(<RolesCreateScreen />);

    await screen.findByDisplayValue('Operator');
    expect(screen.getByText('3 selected')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sorted(sentBody('PUT').permissions)).toEqual([
      'alerts:create',
      'alerts:delete',
      'alerts:update',
      'containers:execute',
      'containers:read',
      'sso:read',
    ]);
  });

  it('keeps the priority of the role it edits', async () => {
    mockParams = { id: 'r1' };
    mockApiFetch.mockResolvedValue({ ...ROLE, priority: 40 });
    await render(<RolesCreateScreen />);

    await screen.findByDisplayValue('Operator');
    await fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('PUT').priority).toBe(40);
  });
});

describe('role detail', () => {
  beforeEach(() => {
    mockParams = { id: 'r1' };
    answer({ [`${ENT}/roles/r1`]: ROLE, [`${ENT}/roles/r1/users`]: USERS });
  });

  it('lists what the role may do and who has it', async () => {
    await render(<RolesDetailScreen />);

    await screen.findByText('Containers: execute, read');
    expect(screen.getByText('Sso: read')).toBeTruthy();
    expect(screen.getByText('User 7')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('assigns a user by the ID the API reads', async () => {
    mockApiFetch.mockImplementation((path: string, options?: { method?: string }) =>
      Promise.resolve(options?.method ? { assigned: true } : path.endsWith('/users') ? USERS : ROLE),
    );
    await render(<RolesDetailScreen />);

    await fireEvent.changeText(await screen.findByPlaceholderText('User ID to assign...'), '8');
    await fireEvent.press(screen.getByLabelText('Assign user'));

    await waitFor(() => expect(sentBody('POST')).toEqual({ user_id: '8' }));
  });
});

describe('role delete', () => {
  it('says that a role with users cannot be deleted', async () => {
    mockParams = { id: 'r1' };
    answer({ [`${ENT}/roles/r1`]: ROLE, [`${ENT}/roles/r1/users`]: USERS });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<RolesDetailScreen />);

    await fireEvent.press(await screen.findByText('Delete Role'));

    expect(alert.mock.calls[0][1]).toBe('Delete this role? A role that still has users cannot be deleted: remove them first.');
    alert.mockRestore();
  });
});

describe('role list', () => {
  it('counts permissions and claims no user count the list does not carry', async () => {
    mockApiFetch.mockResolvedValue({
      roles: [{ id: 'r1', name: 'Operator', description: null, is_system: 0, permission_count: 6 }],
      total: 1,
    });
    await render(<RolesScreen />);

    await screen.findByText('6 permissions');
    expect(screen.queryByText(/user/)).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });
});
