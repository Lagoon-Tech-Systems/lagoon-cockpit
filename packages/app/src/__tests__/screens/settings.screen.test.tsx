import { render, screen } from '@testing-library/react-native';
import SettingsScreen from '../../../app/settings';
import { useLicenseStore } from '../../edition/LicenseStore';

const mockExpoConfig: { version?: string } = {};
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockExpoConfig;
    },
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  Stack: { Screen: () => null },
}));

// The About section appears once the licence has been read.
beforeEach(() => {
  useLicenseStore.setState({ isLoaded: true });
});

afterEach(() => {
  delete mockExpoConfig.version;
});

it('shows the version the build carries', async () => {
  mockExpoConfig.version = '2.3.4';
  await render(<SettingsScreen />);

  expect(await screen.findByText('2.3.4')).toBeTruthy();
});

it('says the version is unknown when the build carries none', async () => {
  await render(<SettingsScreen />);

  expect(await screen.findByText('unknown')).toBeTruthy();
  expect(screen.queryByText('1.0.0')).toBeNull();
});
