import { createWidthStore } from '../../design/widthStore';

/** The PC cover viewer's width: dragged by its inner edge within 320-520 px, saved on this device (Dan, 2026-12-08). */
export const viewerWidth = createWidthStore('mt-cover-viewer-w', 320, 520, 340);
export const reloadViewerWidth = viewerWidth.reload;
