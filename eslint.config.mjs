import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  js.configs.recommended,
  // The app: TypeScript and React. Rules that need type information are left
  // out; `tsc --noEmit` checks the types.
  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: ["packages/app/**/*.{ts,tsx}"],
  })),
  {
    files: ["packages/app/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // A name that starts with "_" is unused on purpose: a hook or state
      // value kept so the component renders exactly as before.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      // Fixing these changes types or when components render. They are
      // warnings, and `npm run lint:app` allows no more warnings than it
      // found when they were switched on: lower the ceiling as they are fixed.
      "@typescript-eslint/no-explicit-any": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    files: ["packages/api/**/*.js", "packages/cli/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        require: "readonly",
        module: "readonly",
        exports: "readonly",
        process: "readonly",
        console: "readonly",
        __dirname: "readonly",
        __filename: "readonly",
        setTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        clearTimeout: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        fetch: "readonly",
        AbortSignal: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "no-console": "off",
      "prefer-const": "error",
      "no-var": "error",
      eqeqeq: ["error", "always"],
    },
  },
  {
    files: ["packages/api/__tests__/**/*.js"],
    languageOptions: {
      globals: {
        describe: "readonly",
        test: "readonly",
        expect: "readonly",
        beforeAll: "readonly",
        beforeEach: "readonly",
        afterAll: "readonly",
        afterEach: "readonly",
        jest: "readonly",
      },
    },
  },
  {
    ignores: [
      "node_modules/",
      "packages/app/node_modules/",
      "packages/app/dist/",
      "packages/app/.expo/",
      "packages/windows-agent/",
      "dist/",
      "data/",
      "*.db",
      "coverage/",
    ],
  },
];
