const mockApiFetch = jest.fn();
jest.mock('../../lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApiFetch(...a) }));

// imported after the mock is registered
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useLicenseStore } = require('../LicenseStore');

const base = {
  edition: 'pro',
  features: ['incidents'],
  limits: { servers: 20 },
  org: 'test-org',
  expiresAt: '2026-12-01T00:00:00.000Z',
  extensions: [],
};

beforeEach(() => {
  mockApiFetch.mockReset();
});

it('keeps the grace days left that the API sends', async () => {
  mockApiFetch.mockResolvedValueOnce({ ...base, graceMode: true, graceDaysLeft: 11 });
  await useLicenseStore.getState().fetchEdition();
  expect(mockApiFetch).toHaveBeenCalledWith('/api/edition');
  expect(useLicenseStore.getState().graceMode).toBe(true);
  expect(useLicenseStore.getState().graceDaysLeft).toBe(11);
});

it('clears the grace days left when the license is valid again', async () => {
  mockApiFetch.mockResolvedValueOnce({ ...base, graceMode: true, graceDaysLeft: 11 });
  await useLicenseStore.getState().fetchEdition();
  mockApiFetch.mockResolvedValueOnce({ ...base, graceMode: false, graceDaysLeft: null });
  await useLicenseStore.getState().fetchEdition();
  expect(useLicenseStore.getState().graceMode).toBe(false);
  expect(useLicenseStore.getState().graceDaysLeft).toBeNull();
});
