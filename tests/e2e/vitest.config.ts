// The browser loop is apart from `npm test`: it builds the app and drives it. npm run test:e2e
export default { test: { include: ['tests/e2e/*.e2e.ts'], testTimeout: 60_000, hookTimeout: 90_000 } };
