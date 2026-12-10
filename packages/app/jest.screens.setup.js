// The first screen test in a cold run loads React Native's components on first
// use, which can take longer than Jest's default 5 seconds. CI always runs cold.
jest.setTimeout(30000);
