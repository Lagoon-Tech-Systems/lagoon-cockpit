// The first screen test in a cold run loads React Native's components on first
// use, which can take longer than Jest's default 5 seconds. CI always runs cold.
jest.setTimeout(30000);

// Reanimated runs its animations through Worklets' native part, which a test
// has no access to. Both libraries ship a stand-in for tests.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
require('react-native-reanimated').setUpTests();
