import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import EncryptionScreen from '../../../app/manage/encryption';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

const ENT = '/api/ext/cockpit-enterprise';

// The shapes the encryption extension answers with. They are pinned on the API
// side by packages/api/__tests__/encryption-contract.test.js: change a field
// there and here.
const ROTATION = {
  id: 'r1',
  status: 'pending',
  algorithm: 'aes-256-cbc',
  kdf_iterations: 256000,
  initiated_by: '1',
  started_at: '2026-12-10 10:00:00',
  completed_at: null,
  error_message: null,
  notes: null,
};
const STATUS = {
  enabled: false,
  sqlcipher_available: true,
  algorithm: 'aes-256-cbc',
  kdf_iterations: 256000,
  page_size: 4096,
  last_rotation: ROTATION,
  pending_rotations: 1,
};

beforeEach(() => {
  useLicenseStore.setState({ edition: 'enterprise', features: ['encryption_at_rest'], isLoaded: true });
  mockApiFetch.mockReset();
  mockApiFetch.mockImplementation((path: string) => {
    if (path === `${ENT}/encryption/status`) return Promise.resolve(STATUS);
    if (path === `${ENT}/encryption/rotations`) return Promise.resolve({ rotations: [ROTATION] });
    if (path === `${ENT}/encryption/config`) return Promise.resolve({ config: {}, sqlcipher_active: true });
    return Promise.resolve({ id: 'r2', status: 'pending' });
  });
});

describe('encryption', () => {
  it('shows whether the database is encrypted, and only what the API has', async () => {
    await render(<EncryptionScreen />);

    // The database is encrypted even though the settings flag is off.
    await screen.findByText('Encryption Active');
    for (const gone of ['Auto-Rotate Keys', 'Key ID', 'Next Rotation']) {
      expect(screen.queryByText(gone)).toBeNull();
    }
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
  });

  it('shows each rotation with its state and start time', async () => {
    await render(<EncryptionScreen />);

    await screen.findByText('Pending');
    expect(screen.getByText('by 1')).toBeTruthy();
    expect(screen.getAllByText(/Dec 10, 2026/).length).toBeGreaterThan(0);
  });

  it('queues a rotation and says it is queued', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(<EncryptionScreen />);

    await fireEvent.press(await screen.findByText('Queue Key Rotation'));
    const [, message, buttons] = alert.mock.calls[0];
    expect(message).toMatch(/maintenance window/);
    await buttons?.[1].onPress?.();

    await waitFor(() =>
      expect(mockApiFetch).toHaveBeenCalledWith(`${ENT}/encryption/rotate-key`, { method: 'POST' }),
    );
  });
});
