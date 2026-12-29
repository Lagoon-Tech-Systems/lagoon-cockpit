import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ChatOpsScreen from '../../../app/manage/chatops';
import ChatOpsCreateScreen from '../../../app/manage/chatops-create';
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

const PRO = '/api/ext/cockpit-pro';

// The shapes the ChatOps extension answers with. They are pinned on the API side
// by packages/api/__tests__/chatops-contract.test.js: change a field there and here.
const CHANNEL = {
  id: 'c1',
  platform: 'slack',
  name: 'Ops',
  config: { webhook_url: 'https://hooks.slack.com/***' },
  events: ['uptime.down', 'uptime.up'],
  enabled: true,
  created_at: '2026-12-10T10:00:00.000Z',
  updated_at: '2026-12-10T10:00:00.000Z',
};

// The API stores UTC and sends it without a zone.
function sqliteTime(date: Date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function answer(answers: Record<string, unknown>) {
  mockApiFetch.mockImplementation((path: string) =>
    path in answers ? Promise.resolve(answers[path]) : Promise.reject(new Error(`no answer for ${path}`)),
  );
}

function sentBody(method: string) {
  const call = mockApiFetch.mock.calls.find(([, options]) => options?.method === method);
  return JSON.parse(call[1].body);
}

beforeEach(() => {
  useLicenseStore.setState({ edition: 'pro', features: ['chatops'], isLoaded: true });
  mockParams = {};
  mockApiFetch.mockReset();
  mockRouter.back.mockReset();
});

describe('chatops create', () => {
  it('sends the ticked events in the field the API reads', async () => {
    mockApiFetch.mockResolvedValue(CHANNEL);
    await render(<ChatOpsCreateScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Alerts - Production'), 'Ops');
    await fireEvent.press(screen.getByText('Slack'));
    await fireEvent.changeText(
      screen.getByPlaceholderText('https://hooks.slack.com/services/...'),
      'https://hooks.slack.example.test/T/B/x',
    );
    await fireEvent.press(screen.getByText('Uptime Down'));
    await fireEvent.press(screen.getByText('Uptime Up'));
    await fireEvent.press(screen.getByText('Create Channel'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('POST')).toEqual({
      name: 'Ops',
      platform: 'slack',
      config: { webhook_url: 'https://hooks.slack.example.test/T/B/x' },
      events: ['uptime.down', 'uptime.up'],
      enabled: true,
    });
  });

  it('keeps the events of the channel it edits', async () => {
    mockParams = { id: 'c1' };
    mockApiFetch.mockResolvedValue({ ...CHANNEL, messages: [] });
    await render(<ChatOpsCreateScreen />);

    await screen.findByDisplayValue('Ops');
    await fireEvent.press(screen.getByText('Update Channel'));

    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(sentBody('PUT').events).toEqual(['uptime.down', 'uptime.up']);
  });
});

describe('chatops list', () => {
  beforeEach(() => {
    answer({
      [`${PRO}/chatops/channels`]: { channels: [CHANNEL] },
      [`${PRO}/chatops/channels/c1/messages?limit=10`]: {
        messages: [
          {
            id: 1,
            channel_id: 'c1',
            event_type: 'test',
            payload: {},
            status: 'sent',
            error: null,
            sent_at: sqliteTime(new Date(Date.now() - 2 * 60 * 60 * 1000 - 60 * 1000)),
          },
        ],
        total: 1,
        limit: 10,
        offset: 0,
      },
    });
  });

  it('counts a channel\'s events and fetches the channel list once', async () => {
    await render(<ChatOpsScreen />);

    await screen.findByText('2 events');
    const lists = mockApiFetch.mock.calls.filter(([path]) => path === `${PRO}/chatops/channels`);
    expect(lists).toHaveLength(1);
  });

  it('shows how long ago a message was sent', async () => {
    await render(<ChatOpsScreen />);

    await fireEvent.press(await screen.findByText('Messages'));

    await screen.findByText('2 hours ago');
  });
});
