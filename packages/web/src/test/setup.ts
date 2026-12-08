import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { resetPacing } from '@media-tracker/shared';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetAuthState } from '../api/auth';
import { localDb } from '../db/local';
import { reloadDeviceLook, TEXT_SCALE_KEY, THEME_KEY } from '../design/deviceLook';
import { setViewportWidth } from './viewport';
import { resetListRegistry } from '../lists/registry';

beforeEach(async () => {
  setViewportWidth(390);
  resetListRegistry();
  sessionStorage.clear();
  localStorage.removeItem(THEME_KEY);
  localStorage.removeItem(TEXT_SCALE_KEY);
  reloadDeviceLook();
  resetAuthState();
  await localDb.delete();
  await localDb.open();
});

afterEach(() => {
  cleanup();
  resetPacing(); // the AniList pacing gap is per page load, not per test
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
});

// The cover viewer's "closed for this session" flag lives in memory; start every test with it showing.
import { setViewerDismissed } from '../screens/list/tableKit';
afterEach(() => setViewerDismissed(false));
