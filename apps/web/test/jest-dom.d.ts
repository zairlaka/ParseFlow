import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';

// Teaches Vitest's expect about the DOM matchers registered in test/setup.ts.
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-empty-object-type, @typescript-eslint/no-empty-interface */
declare module 'vitest' {
  interface Assertion<T = any> extends TestingLibraryMatchers<any, T> {}
  interface AsymmetricMatchersContaining extends TestingLibraryMatchers<any, any> {}
}
export {};
