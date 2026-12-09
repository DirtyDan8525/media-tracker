import { createWidthStore } from '../../design/widthStore';

/** The PC Activity details panel's width (Dan, 2026-12-08): dragged by its inner edge within 320-640 px, saved on this device. */
export const activityPanelWidth = createWidthStore('mt-activity-panel-w', 320, 640, 420);
