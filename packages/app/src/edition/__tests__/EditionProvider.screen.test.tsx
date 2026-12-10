import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { EditionProvider } from '../EditionProvider';
import { useLicenseStore } from '../LicenseStore';
import { useServerStore } from '../../stores/serverStore';

const fetchEdition = jest.fn(async () => {});

beforeEach(() => {
  fetchEdition.mockClear();
  useLicenseStore.setState({ fetchEdition, graceMode: false, graceDaysLeft: null });
  useServerStore.setState({ accessToken: null });
});

it('shows its children and no banner outside a grace period', async () => {
  await render(
    <EditionProvider>
      <Text>child</Text>
    </EditionProvider>,
  );
  expect(screen.getByText('child')).toBeTruthy();
  expect(screen.queryByText(/grace period/)).toBeNull();
});

it('shows the days left in a grace period', async () => {
  useLicenseStore.setState({ graceMode: true, graceDaysLeft: 11 });
  await render(<EditionProvider>{null}</EditionProvider>);
  expect(screen.getByText(/11 days remaining in grace period/)).toBeTruthy();
});

it('fetches the edition only once signed in, and again for a new session', async () => {
  await render(<EditionProvider>{null}</EditionProvider>);
  expect(fetchEdition).not.toHaveBeenCalled();

  await act(async () => useServerStore.setState({ accessToken: 'token-1' }));
  expect(fetchEdition).toHaveBeenCalledTimes(1);

  await act(async () => useServerStore.setState({ accessToken: 'token-2' }));
  expect(fetchEdition).toHaveBeenCalledTimes(2);
});
