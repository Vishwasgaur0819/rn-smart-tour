# Changelog

All notable changes to this project are documented here. This project follows [Semantic Versioning](https://semver.org/).

## 2.2.1 — 2026-12-06

### Added
- **`safeAreaInsets`** on `TourProvider` (`{ top?, bottom? }`, e.g. `useSafeAreaInsets()` from react-native-safe-area-context): tooltip and tip cards stay 8 pt clear of the status bar / notch / Dynamic Island and the home indicator. Optional: without it the top is estimated (50 pt on iPhone, 24 on iPad, the status bar height on edge-to-edge Android).

### Fixed
- **A card pushed to the top of the screen could cover the status bar** (e.g. next to a very tall element, where it fits neither above nor below): it kept only 16 pt from the top, less than an iPhone's status bar with a Dynamic Island (~54 pt). It now stays below the status bar (see `safeAreaInsets`). Cards placed next to their element as usual are unaffected.
- **Android, apps that aren't edge-to-edge (e.g. Expo Go):** the tour layer starts behind the status bar but was sized from the window, so the strip at the bottom of the screen (above the navigation bar) wasn't dimmed, and a card placed at the top could slide under the status bar. The layer now covers the whole window, and cards stay clear of the hidden part. Highlights were already in the right place. Apps whose layer starts at the window's top (iOS, edge-to-edge Android, the example app) are unaffected.

### Checked
- **Expo:** rn-smart-tour 2.2.0 from npm in a new Expo SDK 58 app (React Native 0.88, Expo Router) in Expo Go, on the iOS simulator and an Android emulator: a tour that starts by itself and scrolls, hotspots, Smart Tips, a checklist walkthrough advanced by a real tap, and switching tabs mid-tour.

### Docs
- README: Expo support, and screens with Expo Router (`TourScope` with Expo Router's `useIsFocused`; Expo Router 58 no longer uses React Navigation).

## 2.2.0 — 2026-12-06

Stable release of 2.2, on the `latest` tag (`npm install rn-smart-tour`). Same code as 2.2.0-rc.1. No breaking changes since 2.1.0: with the new options left out, everything behaves as before (except a hotspot's touch area, new in 2.2, which is 44 × 44 pt).

Piloted in a production enterprise React Native app (React Native 0.85, New Architecture) on an iPad: hotspots on a menu item, a leave card and a calendar day, a Smart Tip on a form field, and a "Getting started" checklist ticked off by the real tasks. Checked on an iOS simulator and an Android 12 emulator (see rc.1); a check on an Android phone is still to come.

### Highlights since 2.1.0
- **Hotspots and Smart Tips**: `TourHotspot` (a dot on something new, shown until opened once; `version`, `placement`, `inside`, `hitSlop`) and `TourSmartTip` (an "i" that's always there), with `renderTip` and `hotspotColor`.
- **Checklists**: `checklists`, `useChecklist`, `TourChecklist`; items ticked off by a completed walkthrough, an app event, or the app.
- **Frequency rules**: `maxAutoStartsPerSession`, `autoStartCooldownMs` and tour `priority` for tours that start by themselves.
- **Analytics**: `tip_opened` / `tip_closed` and `checklist_*` events.
- **testIDs** on the built-in controls.

## 2.2.0-rc.1 — 2026-12-06

### Added
- **`hitSlop`** on `TourHotspot`: the touch area around the dot, as a number or per side. Lower it where the dot sits next to other buttons, so a tap meant for them doesn't open the tip (found in a production app: a hotspot on a calendar day's Copy button covered the Swap button next to it).
- testIDs on the built-in controls, for end-to-end tests: `rn-smart-tour-next`, `rn-smart-tour-back`, `rn-smart-tour-skip`, `rn-smart-tour-tip-got-it`, `rn-smart-tour-resume`, `rn-smart-tour-resume-dismiss`.
- Example app: opens on a **Showcase** screen (a small field-sales app with a tour, a hotspot, a Smart Tip and a checklist, all with the built-in UI); the README's GIFs are recorded from it.

### Changed
- A hotspot's default touch area is 44 × 44 pt (12 pt around the dot area, was 14): the platforms' minimum touch target, covering a little less of what's around it.

### Checked
- On an Android 12 emulator (edge-to-edge, real taps and the Back button): highlights match their targets on every step, auto-scroll (nested, horizontal, FlatList by index), Back closes a tour without leaving the screen, steps inside a React Native `Modal`, tours across screens, hotspots and Smart Tips opened by a real tap, a walkthrough step passing a real tap through to the app, checklists. A check on an Android phone is still to come.

## 2.2.0-rc.0 — 2026-12-02

2.2 adds lighter ways to guide users (hotspots, Smart Tips, checklists), and house rules for tours that start by themselves. No breaking changes; with the new options left out, nothing behaves differently.

### Added
- **`maxAutoStartsPerSession`** on `TourProvider` / `createTourController`: at most this many tours start by themselves (`autoStart`) per app session (a new user via `setUserId` starts a new session). Default: no limit.
- **`autoStartCooldownMs`**: after a tour that started by itself ends — finished, skipped, ended for a missing target, or replaced by a tour the user opened — wait this long before the next one starts by itself; the next one starts on its own once the gap is over. The time is stored per user next to the seen tours (`<seen tours key>:auto`), so it survives app restarts; it is only read and written when the option is set. Default: 0.
- **`priority`** on a tour: when several tours could start by themselves, the highest goes first; equal priorities keep the order of `tours`.

Tours started with `startTour` (a Help button, "App Tour", "How do I…?") are never held back by these rules, and don't start the quiet gap.

- **`TourHotspot`**: a pulsing dot on an element ("something new here"). Nothing is dimmed or blocked. Tapping it shows a short tip beside the element; closing the tip (Got it, or a tap anywhere else) marks the hotspot seen for this user (stored with the seen tours), so it never shows again — raise `version` to show it again. The dot sits centred on a corner of the element (`placement`, or `inside` to keep it within), with a white ring and an outline so it stands out on any background. Hidden while a tour runs; `enabled` to switch it off.
- **`TourSmartTip`**: a small "i" next to a field or label that shows a short tip; always available, never marked seen; `children` for your own icon.
- Tip cards are drawn beside the visible part of the element (inside a popup when the element is in one), announced to screen readers, closed by Got it or a tap outside; `renderTip` and `hotspotColor` on the provider; `DefaultTip` exported. A tour that starts closes an open tip; a tour that would start by itself waits until it is closed.
- Analytics: `tip_opened` and `tip_closed` (`reason`: `got_it`, `outside`, `tour`, `app`, `target_gone`), with `tourKind` `'hotspot'` or `'smartTip'` and the tip's id as `tourId`. `TourEvent['tourKind']` gained these two values.
- Engine / controller: `openTip`, `closeTip`, `isHotspotSeen`; state `tip`.
- Example app: a hotspot on Help and a Smart Tip next to "Remark".
- **Checklists**: `checklists` on `TourProvider` / `createTourController`, `useChecklist(id)` and a basic `<TourChecklist id>` card. Items can open a walkthrough (`tourId`) and are ticked off when it is completed (not skipped; `completeOnTour: false` to opt out), when the app reports the real task (`completeOnEvent`, via `emit`, with or without a tour running), or by `completeChecklistItem`. Items can have `when`. Progress and "hidden" are kept per user with the seen tours; calls made before they load are queued. `dismissChecklist` / `resetChecklist`. `useChecklist` re-renders only when that checklist's progress changes.
- Analytics: `checklist_item_completed` (`itemId`, `trigger`, `done`, `total`), `checklist_completed`, `checklist_dismissed`, with `tourKind: 'checklist'`.
- State `contextRevision`: changes when the app `context` or the checklists change.
- Example app: a "Try the demos" checklist.

## 2.1.0 — 2026-12-02

Stable release of 2.1, on the `latest` tag (`npm install rn-smart-tour`). Same code as 2.1.0-rc.3. No breaking API changes since 2.0.0.

Piloted in a production enterprise React Native app (React Native 0.85, New Architecture, React Navigation 7) on an iPad (9th generation, iOS 27): screen tours, "How do I…?" walkthroughs through the drawer, screens, forms and popups, pause and resume, replay from the drawer. Every highlight was checked against its target's real position on the device with a probe, through drawer slides, scrolling, a scrolling calendar under a fixed header, and Resume. The example app was checked on an iOS simulator (React Native 0.88). Not yet checked on an Android device for 2.1.

### Highlights since 2.0.0
- **Per-user seen tours** (`userId`, `setUserId`) and **tour versions** (`version`) — see 2.1.0-rc.0.
- **React Navigation drawer support**: `DrawerTourScope` and `useStartTourAfterDrawerClose`, driven by the drawer state (rc.2).
- **Lists**: scroll containers inside each other, items not rendered yet (`scrollToIndex`), and `visibleInsets` for bars laid over a list (rc.0, rc.3).
- **A highlight always matches what the user sees**: it is re-measured after a step appears, follows its target while the step is shown, covers only the target's visible part (window and scroll containers), and hides when the target is scrolled out of view (rc.1, rc.3).
- **A target counts only when it is on screen**, for showing a step and for Resume, which continues from the latest step whose target is visible or can be scrolled back into view (rc.2, rc.3).
- **Back only when it works**: `canGoBack` on the card props (rc.2).
- **Accessibility**: screen reader announcements per step (`getStepAnnouncement`) and reduce motion (rc.0).
- **Analytics**: `eventId` on every event.
- **Android back button** handled ahead of screens' own handlers while a step is shown.

### Upgrading from 2.0
Nothing has to change. Things that behave differently:
- A custom card (`renderTooltip`) should show Back with `canGoBack` instead of `!isFirstStep`; the built-in card does.
- `PresentedStep.rect` (from `useTourState`) is the visible part of the target, not its full frame.
- `resumeTour` applies a moment later: it measures the candidate steps' targets first.
- A target entirely off screen (a closed drawer, a screen slid away) is no longer highlighted; its step waits for it.
- Seen tours may be stored with a version number; 2.0 reads them as seen.

## 2.1.0-rc.3 — 2026-12-02

Fixes from device testing (iPad 9th generation, iOS 27, React Native 0.85). Found: on a fill-in step pointing at the first day card of a scrolling calendar, scrolling moved the card under the screen's fixed header and the highlight was drawn over the header.

### Fixed
- **The highlight covers only the part of the target the user can see**: the target clipped to the window *and* to every scroll container it sits in (`TourScrollable` / `TourScrollView`, nested ones too). A scroll view clips its content; the tour used to check only the window. `PresentedStep.rect` is now that visible part (a target taller than the screen is drawn to the screen's edge, as before).
- **A target scrolled fully out of view hides its step** (like Floating UI's `hide` middleware and Whatfix's "hide when the element is out of view"). Scrolled back, the step shows again; otherwise the missing-target rule applies (a walkthrough pauses), and **Resume scrolls the target back into view**. Resume still never picks a target whose scroll container is itself off screen (a closed drawer).
- The checks right after a step appears no longer scroll (they measure only), so a user who starts scrolling at once isn't pulled back.

### Added
- `visibleInsets` on `TourScrollable` and `TourScrollView` (and `VisibleInsets`, `TourScrollViewProps` types): edges the app covers, e.g. `{ bottom: 64 }` for a fixed bar laid over the end of a list. Highlights stop at it and targets are scrolled into the uncovered part. Checked on device: the highlight stops at the top of a "Submit" bar instead of covering it.

## 2.1.0-rc.2 — 2026-12-01

Fixes from device testing in a production app (iPad 9th generation, iOS 27, React Native 0.85, React Navigation 7). Found: in a "How do I…?" walkthrough, Back on a step whose previous step was on another screen paused it, and Resume then highlighted a drawer item that was off screen (x = −309): everything dimmed, the card in a corner.

### Fixed
- **`DrawerTourScope` no longer depends on drawer transition events.** React Navigation 7's drawer emits `transitionStart` / `transitionEnd` to its own key, which no listener receives, so the scope never heard the drawer open or close and stayed "open" for good (the drawer content is first built while it opens). It now reads open / closed from the drawer state on each render, and accepts `open` (e.g. from `useDrawerStatus()`). `navigation` is optional.
- **`useStartTourAfterDrawerClose` no longer depends on those events** (it only ever worked through its 600 ms fallback). It waits until the drawer state says closed, then `slideMs` (default 450; the slide measured 446 ms on device), or 2 s if it never says closed. `fallbackMs` is replaced by `slideMs`.
- **A target counts only when it is on screen**: registered in an active scope *and* at least partly inside the window — the "element is visible" rule digital adoption tools use. A step waits while its target is entirely off screen (e.g. a drawer still sliding in); a shown step whose target leaves the screen hides until it is back; and **Resume** continues from the latest step whose target is actually on screen. On device, Resume now continues at "Open the menu" instead of the closed drawer's item.

### Added
- `canGoBack` on `TourTooltipProps` (and `canGoBack()` on the engine): going back would work — the previous step's element is available now. The built-in card shows Back only then, so Back can't send the user to a step on another screen or in a closed drawer. Custom cards should use it instead of `!isFirstStep` for Back.

### Changed
- `resumeTour` measures the candidate steps' targets first, so it applies a moment later (asynchronously).

## 2.1.0-rc.1 — 2026-12-01

Fixes from device testing in a production app (iPad 9th generation, iOS 27, React Native 0.85, New Architecture).

### Fixed
- **The highlight now follows a target that moves while its step is shown.** A scroll container around the target (or anything above it) can move it without a layout event on the target itself: e.g. on a "tap this" step the user can drag on the highlighted row, scrolling the drawer menu under it. On iPad this left the highlight half a row (18pt) off the "MTP" drawer item. While a step is shown, the target's position is now checked every 500 ms (one native measure); if it moved, the highlight follows once it holds still. Nothing is scrolled (it never fights the user) and nothing re-renders when it hasn't moved. Checked on device: an 18pt menu scroll is followed within 1 s.
- **The highlight now corrects itself when the target was measured just before it finished moving.** A spring animation can creep the last 1–2pt so slowly that it reads as still: a drawer item was measured 2pt off while the drawer finished sliding in (and an MTP-screen button while the drawer slid out), and stayed off. The shown target is now measured again 250 ms, 600 ms and 1.2 s after it appears (and after it comes back). Checked on device: corrected by 400 ms.

## 2.1.0-rc.0 — 2026-12-01

Release candidate for 2.1.0, published under `next` (`npm install rn-smart-tour@next`); `latest` stays on 2.0.0. Adds what an enterprise app needs around 2.0: seen tours per user and tour versions, drawer support, nested and virtualized lists, screen reader announcements and reduce motion. No breaking changes. Checked on an iOS simulator (React Native 0.88, New Architecture) with the example's nested-scroll and long-list tour; Android, iPad and a real React Navigation drawer are to be checked before 2.1.0.

### Added
- **Seen tours per user**: `userId` on `TourProvider` and `createTourController`, and `setUserId` on `useTour()` and the controller. Each user's seen tours are stored under their own key (`@rn-dap:seen_tours:user:<id>`). Changing the user ends a running tour without marking it seen and loads the new user's seen tours (calls made meanwhile are queued; a load for a previous user is ignored). The first user on a device with seen tours stored without a user takes them over; later users start fresh. Without `userId`, nothing changes.
- **Tour versions**: `version` on a tour. A tour is seen only if the version seen is at least the current one; raise it to show a changed tour again. Tours seen before (stored as `true`) count as version 1.
- **`eventId`** on every analytics event, for dropping duplicates when a batch is uploaded again.
- **`DrawerTourScope`** (`rn-smart-tour/react-navigation`): drawer content targets count only once the drawer has finished opening (`permanent` for a drawer that is always shown). Uses the drawer's own transition events, no new dependencies.
- **`useStartTourAfterDrawerClose`** (`rn-smart-tour/react-navigation`): starts a tour once the drawer has finished closing (with a fallback for a drawer that reports no close), e.g. for an "App Tour" item in the menu.
- **Scroll containers inside each other**: a target in a horizontal row inside a vertical page (each wrapped in `TourScrollable` / `TourScrollView`) is scrolled into view in both, innermost first, each after the previous scroll has settled. Before, only the nearest container scrolled.
- **Items that aren't rendered yet**: `scrollToIndex: { list, index }` on a step and `name` on `TourScrollable`. If the step's target isn't rendered, the named list is scrolled to the item once per step (after `beforeEnter`, once the list's screen is ready), then the step finds it as usual. `scrollToIndexFailedHandler(listRef)` for a FlatList without `getItemLayout`.

- **Screen readers**: each step is announced when it appears (VoiceOver and TalkBack), once per step: title, description, the action hint and "Step 2 of 5". Works with custom cards. `getStepAnnouncement` changes or translates it (null: say nothing); `defaultStepAnnouncement` is exported.
- **Reduce motion**: with the system setting on, the overlay doesn't fade in and targets are scrolled into view without animating (`reduceMotion` engine option, set by the provider).
- Built-in card: the title is a heading, Skip / Back / Next / Finish are buttons, the position reads "Step 2 of 5", and the resume chip's ✕ has a hint naming the tour. Existing accessibility labels are unchanged, so end-to-end tests that find them keep working.

### Fixed
- **Android back button**: the tour now takes it ahead of back handlers a screen added during the tour (Android asks the newest listener first, and the tour's was added once, when the first step was shown). Before, a screen opened by a step's `beforeEnter` could take the press and leave the tour drawn over a changed screen.
- A target inside a `TourOverlayHost` popup no longer uses the screen's scroll container when the popup's JSX sits inside it.

### Changed
- Seen tours are stored as `true` or, for a tour with a `version`, the version seen. 2.0 reads both as seen, so going back to 2.0 shows nothing again.

### Tooling
- Removed `publishConfig.tag: "next"` from package.json: some npm versions apply it, so `npm publish` of 2.0.0 went to `next` instead of `latest` (fixed with `npm dist-tag add rn-smart-tour@2.0.0 latest`). The publish check now refuses to run while `publishConfig.tag` is set; prereleases are published with `npm publish --tag next`.
- Fixed tests that timed out on a busy machine: the first rendering test of each file also paid React Native's one-off start-up cost (lazy modules and view internals set up on first render; slow on a cold cache, slower with `--coverage`): about 1.5 s on an idle machine, past the 15 s timeout on a busy one. `jest.setup.js` (`setupFilesAfterEnv`) now renders a throwaway tree in a `beforeAll` with its own timeout, so first tests take about 0.15 s. The test timeout is now 30 s (tests use fake timers, so this only affects how soon a hung test is reported). Checked with 3 parallel cold-cache coverage runs: before, 7–8 tests timed out in each; after, all 148 pass and the slowest test takes 7.4 s.
- Render guarantees are tested: a whole tour (start, measuring, re-measuring, steps, pause, resume, finish) commits nothing in the app's subtree, the library's `TourScope` / `TourTarget` included (React `Profiler`); `useTour` doesn't re-render on re-measures; an accessibility setting change doesn't re-render the app.
- The example app has Dashboard and Customers screens (a horizontal KPI row inside a scrolling page, a 200-row list whose item isn't rendered yet) and a User A / User B switch.
- CI runs the tests with coverage. Coverage is collected from every source file and must stay at or above 90% statements, 85% branches, 90% functions and 93% lines.
- `coverage/` is git-ignored.

## 2.0.0 — 2026-10-21

First stable release of 2.x, now on the `latest` tag (`npm install rn-smart-tour`). Same code as 2.0.0-rc.0, which was piloted in a production enterprise React Native app (React Native 0.85, New Architecture) on iPad and on iOS and Android phones: auto-start and replayed screen tours, "How do I…?" walkthroughs across the drawer, screens, forms and popups, pause/resume, blocked starts offline, and the app's own popups opened during a tour.

See 2.0.0-rc.0 below for the highlights, breaking changes since 1.x and known limitations. 1.x stays installable with `npm install rn-smart-tour@1`.

## 2.0.0-rc.0 — 2026-10-19

Release candidate for 2.0.0, published under `next` (`npm install rn-smart-tour@next`). `latest` stays on 1.1.0 until 2.0.0. The API is frozen: only fixes until 2.0.0. This entry sums up 2.0 compared with 1.x; the betas below have the details.

Checked on an Android device (React Native 0.88, New Architecture) with this build: auto-start tour, cross-screen step, popup walkthrough (fill-in step inside a Modal) and the analytics events (completed and target-missing runs). Earlier betas were also checked on iOS (React Native 0.88 and 0.81).

### Highlights
- **Reliable highlights.** A target is measured when its step starts — after scrolling it into view and once it stops moving — and re-measured on layout, rotation, keyboard and app-resume. Screens kept mounted in the background never count (`TourScope`, `NavigationTourScope` for React Navigation), and steps wait for screen transitions to finish.
- **Drawn over the app, not in a Modal.** The app's own popups open above the tour; steps can also point inside popups (`TourOverlayHost`). No more iOS orientation crashes or one-modal-at-a-time conflicts.
- **Walkthroughs ("How do I…?").** `kind: 'walkthrough'`: steps that wait for a tap on the element (`advanceOn: 'press'`) or an app event, fill-in steps (`interactive`), centred cards, pause with a Resume chip when the user leaves the path, `canStart` / `when` checks against app `context`, and `useTourCatalog` for a searchable help list.
- **Your own design.** `renderTooltip`, `renderResumeChip`, `tooltipWidth`, `backdropColor`, `highlightColor`; the card is placed from its measured height.
- **Analytics.** `onEvent` reports every start, step shown, completion, exit (and why), blocked start, pause, resume and missing target, grouped by `runId`.
- **Outside React.** `createTourController` for deep links and notifications.
- **Fast.** Mounting and measuring targets re-render nothing; components subscribe only to the state they use.

### Breaking changes (see "Upgrading from 1.x" in the README)
- React ≥ 18 and React Native ≥ 0.73.
- `TourProvider` must wrap the whole app (the overlay is a layer over its children).
- A step appears a few frames after it starts, once its target has stopped moving.
- `useDap().targets` only holds the step being shown; `requestScroll` does nothing (scrolling is automatic).
- The 1.x names (`DapProvider`, `DapTarget`, `DapScrollView`, `useDap`) still work and are deprecated. Seen state stored by 1.x is kept.

### Since 2.0.0-beta.5
- Added `onEvent` (analytics) on `TourProvider` and `createTourController`.
- Fixed: `TourProvider` no longer clears a controller's `onStartBlocked` when the provider doesn't pass one.

### Known limitations
- Only a target's nearest scroll container is scrolled: a target in a horizontal row inside a vertical list is brought into view sideways, not down.
- A target moved by a transform animation (a sliding drawer or sheet) is measured once it stops for 3 frames or after 600 ms; gate such targets with a `TourScope` that is active once the animation has finished.
- Items of a virtualized list (`FlatList`) that aren't rendered can't be reached.

## 2.0.0-beta.5 — 2026-10-19

Walkthroughs through forms and popups.

### Added
- `interactive: true` on steps: the highlighted element stays usable (type in a field, open a picker) and the step moves on with Next, or with `advanceOn: { event }`. The element gets the action ring; the rest of the screen stays blocked.
- `TourOverlayHost`: wrap a modal's content in it, and steps whose target is inside are drawn inside the modal, above its content, with the provider's card and colors. The resume chip stays at the app root. Outside a `TourProvider` it renders just its children.
- `TourTooltipProps.isInteractive`; the built-in card says "Use the highlighted item, then tap Next."
- `PresentedStep.hostId`: the host a step is drawn in (`null` for the app root).

## 2.0.0-beta.4 — 2026-10-19

Walkthroughs: "How do I…?" guidance through real tasks.

### Added
- `advanceOn` on steps: `'press'` keeps the highlighted element tappable (with a ring around it) and moves on when the user taps it; `{ event }` moves on when the app calls `emit(event)`. Other steps now block taps on the highlighted element explicitly.
- Steps without a `targetId` are drawn as a centred card (intros, "All done!").
- `kind: 'walkthrough'`, `title`, `description`, `keywords` on tours, and `useTourCatalog({ kind, query })` to list and search them in a help screen.
- Pause and resume: `onMissingTarget: 'pause'` (the default for walkthroughs) hides the tour and shows a "Resume" chip (`renderResumeChip` to customize). `resumeTour()` continues from the latest step whose element is on screen; `pauseTour()`; `status: 'paused'`.
- `canStart(context)` on tours with `onStartBlocked(tour, reason)` on the provider; blocked auto-starts are skipped silently.
- `when(context)` on steps; `TourProvider` / `createTourController` take `context`. Step indicators count only the steps shown.
- `TourTooltipProps.isActionStep` / `isCentered`; the built-in card hides Next on action steps and says "Exit" in walkthroughs.

### Changed
- `PresentedStep.rect` is `null` for centred steps.
- An auto-start tour starts when its first step *with a target* is on screen (centred intro cards don't count).
- `presentation="modal"` can't let taps through to the app, so action steps there show a Next button.

## 2.0.0-beta.3 — 2026-10-19

### Changed
- The overlay is now drawn as a layer over the app (next to `TourProvider`'s children) instead of a React Native `Modal`. On iOS only one modal can be presented at a time, so the Modal overlay conflicted with the app's own modals: a tour started while a popup was open never appeared (and stayed "active" invisibly; on iPad the retry raised the orientation error), and a popup opened during a tour could fail to appear. Now the app's modals simply open above the tour, and the tour is still there when they close. The Android back button closes an open popup first, then the tour.
- `TourProvider` must wrap the whole app (as documented); the layer measures where it starts in the window, so a provider below a header or safe-area padding still lines up.

### Added
- `presentation: 'root' | 'modal'` on `TourProvider` (default `'root'`). Use `'modal'` only if a tour points at elements inside another Modal.

## 2.0.0-beta.2 — 2026-10-19

### Fixed
- iOS: in apps that only allow landscape (or only some orientations), showing a tour raised "Modal was presented with 0x2 orientation mask but the application only supports 0x18". The overlay's Modal used React Native's default of portrait only; it now allows every orientation, and iOS limits it to the app's Info.plist.

### Added
- `supportedOrientations` on `TourProvider`, to give the overlay the same orientations as the app's other modals.

### Tooling
- `npm publish` refuses to publish a prerelease unless `--tag next` is passed (and a stable version with `--tag next`). npm 10 ignores `publishConfig.tag`, which would have put a beta on `latest`.

## 2.0.0-beta.1 — 2026-10-18

### Added
- `renderTooltip` on `TourProvider`: draw the tooltip card with your own components and theme. It receives `TourTooltipProps` (the step, its index and count, `isFirstStep` / `isLastStep`, and `next` / `prev` / `skip`). The built-in card is exported as `DefaultTooltip`.
- `tooltipWidth` and `backdropColor` on `TourProvider`.

### Changed
- The card is placed using its measured height: below the target by default (above for `position: 'top'`), flipping to the other side when it doesn't fit, and kept on screen. `'left'` / `'right'` fall back to below/above when there's no room beside the target (they used to get a negative width). The card stays invisible until measured, so it never jumps into place.

## 2.0.0-beta.0 — 2026-10-16

Published under the `next` tag: `npm install rn-smart-tour@next`. `latest` stays on 1.1.0 until 2.0.0 is stable.

Checked on device: iOS and Android with React Native 0.88 (New Architecture, React 19), and iOS with React Native 0.81 on the old architecture, using React Navigation 7 (native-stack) and a FlatList. Unit tests run against React Native 0.73 (React 18).

### New core
- Targets register a ref only. A target is measured when its step becomes current: it is scrolled into view if needed, then measured every frame until it stops moving, and only then shown. While shown, it is re-measured when its layout changes, the window resizes, the keyboard opens or closes, or the app returns to the foreground.
- Tour state lives in a small external store read with `useSyncExternalStore`. Mounting, moving or measuring targets no longer re-renders `TourTarget`s or components using `useTour`.
- Moving between steps keeps the current step on screen until the next one is measured (no flicker), and taps on "Next" during that time are ignored.
- The overlay fades in and disappears instantly. (The Modal's own fade-out used to leave the previous step drawn over a screen that was navigating away.)

### Added
- New names: `TourProvider`, `TourTarget`, `TourScrollView`, `useTour`.
- `TourScope`: targets only count while their scope is active, so screens kept mounted in the background are never highlighted.
- `rn-smart-tour/react-navigation` → `NavigationTourScope`: a scope that is active while its screen is focused and not animating. `@react-navigation/native` (≥ 6) is an optional peer dependency.
- `TourScrollable`: auto-scroll for any scroll container (`ScrollView`, `FlatList`, `SectionList`); each target uses its nearest one, so several lists and nested screens work.
- Step options: `beforeEnter` (e.g. navigate to the screen with the target; awaited), `onMissingTarget: 'end' | 'skip'`, `targetTimeoutMs`.
- `useTour().status` (`'idle' | 'waiting' | 'active'`) and `useTourState(selector)` for components that need specific state.
- A development warning when several on-screen targets share a name.

### Changed (breaking)
- Peer dependencies: React ≥ 18, React Native ≥ 0.73.
- A step appears a few frames after it starts (once its target has stopped moving) rather than immediately.
- `useDap().targets` only contains the measurement of the step being shown. `requestScroll`, `_registerScrollRef` and `_unregisterScrollRef` do nothing; scrolling is automatic.
- `DapProvider`, `DapTarget`, `DapScrollView` and `useDap` still work but are deprecated.

## 1.1.0 — 2026-10-16

### Added
- `startTour(id, { force: true })` replays a tour that was already seen (e.g. from a Help button).
- `resetTour(id)` and `resetAll()` mark tours as unseen again and persist that.
- `missingTargetTimeoutMs` prop on `DapProvider` (default 3000).
- The Android back button dismisses the tour, like Skip.
- `DapScrollView` forwards its `ref` to the inner `ScrollView`.
- Published build now ships CommonJS, ES modules and type declarations with an `exports` map, plus a `LICENSE` file.

### Fixed
- A tour whose current step's target is not on screen no longer stays active and invisible (which also blocked every other auto-start tour). It now ends without being marked as seen.
- Two quick taps on Next could move past the last step and leave a stuck tour.
- After auto-scrolling, the highlight stayed where the target used to be. The target is now measured again once the scroll finishes, and whenever a step becomes active.
- `startTour` called before storage had loaded could show an already-seen tour. Such calls are now queued until storage is ready.
- Passing `storageAdapter` as an inline object reloaded storage on every render.
- A storage adapter whose `setItem` throws synchronously no longer crashes the app.
- `stopTour(false)` could permanently block that tour from auto-starting for the rest of the session; behaviour is now consistent: any stopped tour waits for the next app launch (or `resetTour`) before auto-starting again.
- On the New Architecture, auto-scroll did nothing (it passed a numeric node handle to `measureLayout`, which only logs "must be called with a ref to a native component"). It now measures relative to the ScrollView's content container ref; `findNodeHandle` is only a fallback for older React Native versions.
- On the New Architecture, the area below the highlighted target was not dimmed and tooltips with `position: 'top'` were drawn off-screen, because the overlay relied on the Modal's container filling the screen. The overlay is now sized from the window dimensions.
- Steps whose target is outside the `DapScrollView` (e.g. a header button) no longer log a measurement warning on every step.
- Passing `onLayout` to `DapTarget` replaced the library's own handler, so the target was never measured.
- When several `DapScrollView`s mount and unmount, one unmounting no longer clears another's registration.
- The published JavaScript no longer contains raw JSX, so apps' Jest tests can import the package without extra `transformIgnorePatterns`.

### Changed
- `peerDependencies` now state the real minimums: React ≥ 17 and React Native ≥ 0.65 (`Dimensions` subscriptions with `.remove()` need 0.65).
- Build output moved from `dist/` to `lib/`. Import paths (`'rn-smart-tour'`) are unchanged.
- Log messages are prefixed `[rn-smart-tour]`. The storage key is unchanged (`@rn-dap:seen_tours`), so existing seen state is kept.

## 1.0.8 and earlier

Released before this changelog was kept. See the git history (`v1.0.3` … `v1.0.8` tags).
