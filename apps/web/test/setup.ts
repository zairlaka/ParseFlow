import '@testing-library/dom';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

// Register the DOM matchers with this test runner's expect.
expect.extend(matchers);

// jsdom does not implement scrolling. Components call it to bring a page into view; a no-op is enough here.
Element.prototype.scrollIntoView = () => {};

// Vitest does not expose globals here, so Testing Library's automatic cleanup is wired explicitly.
afterEach(() => {
  cleanup();
});
