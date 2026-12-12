import '@testing-library/dom';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

// Register the DOM matchers with this test runner's expect.
expect.extend(matchers);

// Vitest does not expose globals here, so Testing Library's automatic cleanup is wired explicitly.
afterEach(() => {
  cleanup();
});
