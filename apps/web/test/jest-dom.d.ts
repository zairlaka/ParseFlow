import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';

// Teaches Vitest's expect about the DOM matchers registered in test/setup.ts.
declare module 'vitest' {
  // The interfaces must be empty and generic over the subject, so they can extend the matcher types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-empty-object-type
  interface Assertion<T = any> extends TestingLibraryMatchers<any, T> {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-empty-object-type
  interface AsymmetricMatchersContaining extends TestingLibraryMatchers<any, any> {}
}
export {};
