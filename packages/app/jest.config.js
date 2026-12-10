/** Two Jest projects, run together by `npx jest`:
 *  - logic: node env, no React Native rendering; framework-free modules and stores.
 *  - screens: the jest-expo preset renders components and screens with
 *    @testing-library/react-native. Test files end in `.screen.test.tsx` and
 *    live under src/: a file under app/ would become an Expo Router route. */
module.exports = {
  projects: [
    {
      displayName: 'logic',
      testEnvironment: 'node',
      roots: ['<rootDir>/src'],
      testMatch: ['**/__tests__/**/*.test.ts'],
      transform: {
        '^.+\\.(ts|tsx|js|jsx)$': ['babel-jest', { presets: ['babel-preset-expo'] }],
      },
    },
    {
      displayName: 'screens',
      preset: 'jest-expo',
      setupFilesAfterEnv: ['<rootDir>/jest.screens.setup.js'],
      roots: ['<rootDir>/src'],
      testMatch: ['**/__tests__/**/*.screen.test.tsx'],
    },
  ],
};
