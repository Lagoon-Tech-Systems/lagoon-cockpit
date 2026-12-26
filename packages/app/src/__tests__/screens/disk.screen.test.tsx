import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useServerStore } from '../../stores/serverStore';
import DiskScreen from '../../../app/manage/disk';

const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  Stack: { Screen: () => null },
}));

const DISK = {
  containers: { count: 3, size: 1024 },
  images: { count: 5, size: 2048 },
  volumes: { count: 2, size: 4096 },
  buildCache: { count: 1, size: 512 },
  totalSize: 7680,
};

// What POST /api/system/prune answers: a list of removed items per kind.
const PRUNED = {
  containers: { deleted: ['c1', 'c2'], spaceReclaimed: 1024 },
  images: { deleted: [{ Deleted: 'sha256:a' }, { Deleted: 'sha256:b' }, { Untagged: 'old:1' }], spaceReclaimed: 2048 },
  volumes: { deleted: [], spaceReclaimed: 0 },
  networks: { deleted: ['old_net'] },
  totalReclaimed: 3072,
};

beforeEach(() => {
  mockApiFetch.mockReset();
  mockApiFetch.mockImplementation((path: string) => Promise.resolve(path === '/api/system/prune' ? PRUNED : DISK));
  useServerStore.setState({ userRole: 'admin' });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

it('says how many items a prune removed', async () => {
  await render(<DiskScreen />);
  await fireEvent.press(await screen.findByText('System Prune'));

  // The first alert asks to confirm; pressing its destructive button runs the prune.
  const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
  await buttons.find((b: { text: string }) => b.text === 'Prune Everything').onPress();

  await waitFor(() =>
    expect(Alert.alert).toHaveBeenLastCalledWith(
      'System Prune Complete',
      'Total reclaimed: 3.0 KB\n\n' +
        'Containers removed: 2\n' +
        'Images removed: 3\n' +
        'Volumes removed: 0\n' +
        'Networks removed: 1',
    ),
  );
});
