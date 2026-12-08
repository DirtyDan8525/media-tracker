# Polish backlog

Items still open after the 2026-11-20 pass. Everything else from the earlier list was fixed, found already done, or dropped as no longer applicable.

## Skipped
- Stats / lists: Retry shows the full skeleton briefly (TanStack pending state); the alternative (keep the error card visible with a busy button) is a design choice, not a bug fix.
- Phase 4 / 4b: no e2e test of the full social flow (sign up, approve, add friend, react/comment, Add to mine); a large test needing the multi-user dev setup, not a small item.
- Phase 4 / 4b: raise PBKDF2 rounds (30,000 now, for the Workers Free CPU budget) only if the plan becomes Paid (verification already accepts 10k-100k; consider rehash-on-login). Deliberately left as is.
- Phase 4 / 4b: an ex-friend can't see or delete their own old comments on your posts (whole thread hidden); needs a visibility-rule decision.
- Phase 4 / 4b: no "last seen" divider in the feed; unread isn't refetched after a reaction. Design calls, left for Dan.
- Phase 4 / 4b: Compare lists have no paging; group Top 5 rows don't link (no ids); friend Stats tab omits histogram and tier lines; exact `@name` search isn't offered when it isn't a prefix match. Feature-sized.
- Phase 4 / 4b: Add to mine (from Compare) stays on the list instead of opening the new entry. DELIBERATE (for adding several); keep as is.
- Phase 4 / 4b sign-in: default to the Sign in tab on devices that signed in before; rate-limit countdown; keep the username after a failed sign-in; in-app Change password; "Done" on the reset-link card. Feature-sized.
- Navigation: no requests dot on the PC side-nav profile row; the PC Friends row already carries the requests count, and a dot needs nav.css (another worker's file).
- Phase 5: titles fitted under Phase 3c get their typed number from the fitted value (a 10 may show 9.97); no code fix, Dan can retype.
- Phase 5: Home tap-to-top, Add-to remembering the last list, Activity's + opening the sheet in place. New behaviour, not polish.
- Phase 5: imported planned titles have no Plan to watch position until the first reorder; assigning one needs an extra import statement, and a full chunk already uses the 50-query D1 budget (packages/shared/src/importLimits.ts), so it needs a re-budget.

## Messages (open)
- Admin Delete account: an emptied group chat stays as an empty row (the pictures in R2 are removed now).
- Real R2 pictures and the phone chat height against the bottom bar weren't checked on a device.

## Screen audit (npm run audit:screens, 2026-11-23)
Accepted findings (greyed in audit-report/index.html, reasons in packages/web/e2e/audit/screens.audit.ts ACCEPTED):
- `/api/push/key` 503 on every screen: the audit server has no push (VAPID) keys; production answers 200.
- Public profile covers 502: the cover proxy rightly refuses the audit's `.local` cover host.
- Public link field (Settings, Edit profile): read-only with Copy/Share; a long address scrolls inside it.
- Tap targets: one-line chat bubbles (41 px, message text with a hold menu), short title links ("Pluto", 44 px tall), text inputs 42 px inside their 44 px box.
- axe `label-content-name-mismatch` is switched off: badge/summary labels ("Friends, 4 new") start with the visible name.
Not covered by the checks (look at the screenshots): visual alignment and spacing, real covers from the network, push prompts, real voice memos/photos.
