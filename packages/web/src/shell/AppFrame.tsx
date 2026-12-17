import { useSlashSearch } from './useSlashSearch';
import { Outlet, useSearchParams } from 'react-router';
import { PopoutContext, PopoutLinks } from './popout';
import { BackfillProvider } from '../backfill/useBackfill';
import { useAppSettings } from '../data/appSettings';
import { useUnread } from '../data/feed';
import { useListCounts } from '../data/useEntries';
import { BottomTabs } from '../design/components/BottomTabs';
import { SideNav } from '../design/components/SideNav';
import { useIsWide } from '../hooks';
import { useKeyboardLayout } from './useKeyboardLayout';
import { useSaveSettings } from '../data/useMe';
import { useEnabledLists } from './useLists';
import { useCurrentList } from './currentList';
import { CoverViewerContext } from '../screens/list/tableKit';
import { CoverViewerNoteContext } from '../screens/list/CoverViewer';
import { setNavWidth, useNavWidth } from './navWidth';
import { OnboardingHost } from '../screens/onboarding/OnboardingHost';
import { AiringUploader } from '../data/airing';
import { AddFriendProvider } from './AddFriendHost';
import { AddBubble } from './AddBubble';
import { AddProvider } from './AddHost';
import { QuietBanner } from './QuietBanner';
import { useSessionMe } from './SessionGate';
import { useDeviceDefaults } from '../data/deviceDefaults';
import '../design/nav.css';

/**
 * Nav + content. Phone (< 768 px): content above the bottom bar, with the floating Add bubble.
 * PC: side nav beside the content.
 */
export function AppFrame() {
  const [params] = useSearchParams();
  // The chat pop-out window (?popout=1): just the page, no nav, tabs, Add bubble or prompts.
  if (params.get('popout') === '1') {
    return (
      <BackfillProvider>
        <AddFriendProvider>
          <PopoutContext.Provider value><PopoutLinks><div className="frame frame--popout"><main className="frame__main"><Outlet /></main></div></PopoutLinks></PopoutContext.Provider>
        </AddFriendProvider>
      </BackfillProvider>
    );
  }
  return (
    <BackfillProvider>
      <AddFriendProvider>
        <AddProvider>
          <FrameLayout />
        </AddProvider>
        <OnboardingHost />
        <AiringUploader />
      </AddFriendProvider>
    </BackfillProvider>
  );
}

function FrameLayout() {
  const me = useSessionMe();
  const wide = useIsWide();
  useKeyboardLayout();
  const counts = useListCounts().data ?? {};
  const lists = useEnabledLists();
  const { features } = useAppSettings();
  const unread = useUnread().data;
  const activityCount = unread?.feed ?? 0;
  const messagesCount = features.messages ? unread?.messages ?? 0 : 0;
  // Incoming friend requests. The Friends badge (phone tab and PC row) adds the unread messages.
  const requestsCount = features.friends ? unread?.requests ?? 0 : 0;
  const current = useCurrentList();
  const save = useSaveSettings();
  const { side, collapsed } = me.settings.nav;
  const savedWidth = useNavWidth();
  const startWidth = useDeviceDefaults().navWidth;
  const navWidth = savedWidth ?? startWidth;
  useSlashSearch(wide);
  if (wide) {
    return (
      <div className={`frame frame--wide${side === 'right' ? ' frame--nav-right' : ''}`}>
        <SideNav lists={lists} counts={counts} activityCount={activityCount} messagesCount={messagesCount} friendsCount={requestsCount}
          showActivity={features.feed} showMessages={features.messages} showFriends={features.friends} showSharpen={features.closeCalls} me={me}
          collapsed={collapsed} onToggleCollapsed={() => save.mutate({ nav: { collapsed: !collapsed } })}
          side={side} width={navWidth} onWidthChange={setNavWidth} onWidthReset={() => setNavWidth(null)} />
        <main className="frame__main">
          <QuietBanner />
          <CoverViewerContext.Provider value={me.settings.coverViewer}>
            <CoverViewerNoteContext.Provider value><Outlet /></CoverViewerNoteContext.Provider>
          </CoverViewerContext.Provider>
        </main>
      </div>
    );
  }
  return (
    <div className="frame frame--phone">
      <main className="frame__main">
        <QuietBanner />
        <Outlet />
      </main>
      <AddBubble current={current} />
      <BottomTabs activityCount={activityCount} messagesCount={messagesCount} friendsCount={requestsCount} showActivity={features.feed} showMessages={features.messages} showFriends={features.friends} />
    </div>
  );
}
