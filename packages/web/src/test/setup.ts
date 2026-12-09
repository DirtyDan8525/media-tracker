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
  localStorage.removeItem('mt.signedInBefore');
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

// The PC cover viewer now always shows a title (the first row by default), which would duplicate titles in every list test.
// Tests start with it hidden; cover viewer tests switch it on (setViewerDismissed(false)).
import { setViewerDismissed } from '../screens/list/tableKit';
beforeEach(() => setViewerDismissed(true));
import { reloadViewerWidth } from '../screens/list/viewerWidth';
import { activityPanelWidth } from '../screens/activity/panelWidth';
beforeEach(() => { localStorage.removeItem('mt-cover-viewer-w'); localStorage.removeItem('mt-activity-panel-w'); reloadViewerWidth(); activityPanelWidth.reload(); });
