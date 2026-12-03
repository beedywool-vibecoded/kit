// Every word the kit shows or reads out itself (Close, Cancel, Loading, "3 min ago"…), in one place.
// English by default. An app with its own translations replaces them once at startup, before
// mounting: `setKitText({ cancel: () => t('common.cancel') })`. A function is read at render time,
// so a language switched while the app runs reaches the kit too (Forge). Words that take a value
// ("Search <label>", "<n> min ago") are functions of that one string.
// Shared by every kit file: add a module's words in its own block below.

type Text = string | ((arg?: string) => string);
export type KitText = Text;
const fn =
    (f: (arg: string) => string): Text =>
    (arg?: string) =>
        f(arg ?? '');

const texts = {
    // Dialogs, menus, selects, loaders, snackbar, confirmations (components/)
    close: 'Close' as Text,
    cancel: 'Cancel' as Text,
    dismiss: 'Dismiss' as Text,
    loading: 'Loading' as Text,
    moreActions: 'More actions' as Text,
    searchIn: ((what?: string) => (what ? `Search ${what}` : 'Search')) as Text,
    noMatch: 'No match' as Text,
    delete: 'Delete' as Text,
    cantUndo: "This can't be undone." as Text,

    // The shell (AppShell, AppTabs)
    sections: 'Sections' as Text,
    moreSections: 'More sections' as Text,
    closeMoreSections: 'Close more sections' as Text,
    offline: 'Offline' as Text,
    installApp: 'Install app' as Text,
    home: fn((app) => `${app} home`),
    withNews: fn((n) => `${n} with news`),
    navClosed: fn((label) => `${label}, closed`),

    // lib/theme.ts: the seed colors in Settings → Appearance
    seedViolet: 'Violet' as Text,
    seedTeal: 'Teal' as Text,
    seedBlue: 'Blue' as Text,
    seedRose: 'Rose' as Text,
    seedGreen: 'Green' as Text,
    seedOrange: 'Orange' as Text,
    seedRed: 'Red' as Text,
    seedIndigo: 'Indigo' as Text,
    seedOlive: 'Olive' as Text,
    seedSlate: 'Slate' as Text,

    // lib/api.ts: the request failed before or at the server
    serverUnreachable: 'Server unreachable.' as Text,
    youAreOffline: 'You are offline.' as Text,
    http401: 'Sign-in required.' as Text,
    http404: 'Not found.' as Text,
    http429: 'Too many requests, wait a moment.' as Text,
    http502: 'The server is not responding.' as Text,
    httpOther: fn((status) => `Error ${status}`),

    // lib/duration.ts, lib/format.ts: units take the number; hoursMinutes takes "h:mm"
    unitDays: fn((n) => `${n}d`),
    unitHours: fn((n) => `${n}h`),
    unitMinutes: fn((n) => `${n}m`),
    unitSeconds: fn((n) => `${n}s`),
    hoursMinutes: fn((hm) => {
        const [h, m] = hm.split(':');
        return `${h}h ${Number(m)}m`;
    }),
    never: 'never' as Text,
    justNow: 'just now' as Text,
    minAgo: fn((n) => `${n} min ago`),
    hoursAgo: fn((n) => `${n} h ago`),
    yesterday: 'yesterday' as Text,
    daysAgo: fn((n) => `${n} days ago`),
    expired: 'expired' as Text,
    inMinutes: fn((n) => `in ${n} min`),
    inHours: fn((n) => `in ${n} h`),
    inDays: fn((n) => `in ${n} days`),

    // lib/staleChunks.ts
    pageFailed: 'This page could not open. Check your connection.' as Text,

    // lib/pwa.ts: the update line in Settings
    updateReadyToInstall: 'Update ready to install.' as Text,
    updateInstalled: 'Update installed.' as Text,
    updateCheckUnavailable: 'Update check unavailable.' as Text,
    updateByBrowser: 'Updates are handled by the browser.' as Text,
    updateReloadToCheck: 'Reload the page to check the version.' as Text,
    updateReload: 'Reload the page. If needed, close and reopen the app.' as Text,
    updateReady: 'Update ready.' as Text,
    updateLatest: 'You already have the latest version.' as Text,
    updateCheckFailed: 'Check failed. Check your connection.' as Text,
    updateNone: 'No update ready. Reload the page.' as Text,
    updating: 'Updating…' as Text,

    // lib/launcherLink.ts (arg: the app's name)
    launcherSignInFirst: fn((app) => `Sign in to ${app}, then open it again.`),
    launcherLinked: 'Notifications now come through the Launcher.' as Text,

    // lib/push.ts, components/PushControl.vue (arg: the app's name)
    pushAddToHome: fn((app) => `Add ${app} to the Home Screen first, then open it from there.`),
    pushUnavailable: 'Notifications are not available in this browser.' as Text,
    pushBlocked: 'Blocked: allow notifications in browser settings.' as Text,
    pushNotOn: 'Notifications are not on in this browser.' as Text,
    pushTestSent: 'Test sent.' as Text,
    pushTitle: 'Notifications' as Text,
    pushIos: fn((app) => `On iPhone and iPad, add ${app} to the Home Screen first, then open it from there.`),
    pushNotHere: 'Not available in this browser.' as Text,
    pushInLauncher: fn(
        (app) =>
            `Inside the Launcher, notifications are turned on in ${app} opened on its own. They then reach this device however you open it.`
    ),
    pushDenied: 'Blocked: allow them in browser settings.' as Text,
    pushOnHere: 'On for this device.' as Text,
    pushAbout: 'Get a notification on this device when something changes.' as Text,
    pushDetails: 'Show details' as Text,
    pushDetailsOn: 'Shown on the lock screen too.' as Text,
    pushDetailsOff: fn((app) => `Only "${app}" and a neutral line.`),
    pushViaLauncher: 'Through the Launcher' as Text,
    pushViaLauncherHint: 'Unlink it in the Launcher to get them here again.' as Text,
    pushLauncherTestSent: 'Test sent through the Launcher.' as Text,
    pushTest: 'Test' as Text,
    pushTestHint: 'Send a notification to this device.' as Text,
    pushSendTest: 'Send test' as Text,
    pushTurnOn: 'Turn on' as Text,

    // lib/applock.ts, AppLockScreen, AppLockSettings, SetPinDialog (arg: the app's name, or seconds)
    lockIsLocked: fn((app) => `${app} is locked`),
    lockEnterPin: 'Enter your PIN' as Text,
    lockWrongPin: 'Wrong PIN' as Text,
    lockWait: fn((s) => `Too many tries. Wait ${s} s.`),
    lockPin: 'PIN' as Text,
    lockUnlockBiometrics: 'Unlock with biometrics' as Text,
    lockForgotPin: 'Forgot PIN?' as Text,
    lockForgotTitle: 'Forgot your PIN?' as Text,
    lockForgotText: 'This removes the PIN and signs you out.' as Text,
    lockForgotAction: 'Remove PIN' as Text,
    lockImmediately: 'Immediately' as Text,
    lockTheAppLock: 'the app lock' as Text,
    lockOpensWithoutPin: fn((app) => `${app} opens without a PIN on this device.`),
    lockTurnOff: 'Turn off' as Text,
    lockOff: 'App lock off.' as Text,
    lockOn: 'App lock on.' as Text,
    lockBiometricsOn: 'Biometrics on.' as Text,
    lockBiometricsFailed: 'Biometrics could not be set up on this device.' as Text,
    lockBiometricsHint: 'Fingerprint, face or screen lock' as Text,
    lockPinOnHint: fn((app) => `Asked when ${app} opens and after it was in the background.`),
    lockPinOffHint: fn((app) => `Hides ${app} behind a PIN on this device.`),
    lockChangePin: 'Change PIN' as Text,
    lockSetPin: 'Set a PIN' as Text,
    lockSavePin: 'Save PIN' as Text,
    lockPinChanged: 'PIN changed.' as Text,
    lockPinNote: '4 to 8 digits, kept on this device only.' as Text,
    lockPinsDiffer: 'The PINs differ' as Text,
    lockPinAgain: 'PIN again' as Text,
    lockAfter: 'Lock after' as Text,
    lockAfterHint: 'Time away before the PIN is asked' as Text,
    lockNow: 'Lock now' as Text,
    lockNowHint: fn((app) => `Hide ${app} right away`),

    // lib/storage.ts, components/StorageCard.vue (arg: a provider's or the app's name)
    storageUnavailable: 'Connections are not available.' as Text,
    storageAllowPopups: 'Allow pop-ups to connect Google Drive.' as Text,
    storageConnected: 'Connected' as Text,
    storageNotSetUp: 'Not set up on this server.' as Text,
    storageNotConnected: 'Not connected.' as Text,
    storageTelegramHint: 'Not connected. A user account, signed in once.' as Text,
    storageConnect: fn((provider) => `Connect ${provider}`),
    storageConnectAgain: 'Connect again' as Text,
    storageDisconnect: 'Disconnect' as Text,
    storageDisconnectTitle: fn((provider) => `Disconnect ${provider}?`),
    storageDisconnected: fn((provider) => `${provider} disconnected.`),
    storageFilesStay: fn((app) => `Files already there stay there. ${app} keeps none of them.`),
    storageEndsSession: 'This session ends on Telegram. Nothing else changes.' as Text,
    storageNewFilesGoTo: 'New files go to' as Text,
    storageNewFilesTo: fn((provider) => `New files go to ${provider}.`),
    storageFavoriteHint: 'When it fails, the next one takes the file.' as Text,

    // NextcloudDialog, TelegramDialog (…Connected: the account's name or ''; tgTwoStep: the hint or '')
    signIn: 'Sign in' as Text,
    signingIn: 'Signing in' as Text,
    sending: 'Sending' as Text,
    opening: 'Opening' as Text,
    ncIntro: 'You sign in on your Nextcloud’s own page.' as Text,
    ncServer: 'Server address' as Text,
    ncWaitingShort: 'Waiting' as Text,
    ncWaiting: 'Waiting for you to sign in.' as Text,
    ncOpenPage: 'Open the sign-in page' as Text,
    ncChangeAddress: 'Change the address' as Text,
    ncExpired: 'This sign-in expired: start again.' as Text,
    ncConnected: fn((name) => (name ? `Nextcloud connected (${name}).` : 'Nextcloud connected.')),
    tgIntro: 'A user account, signed in here once. A spare account is best.' as Text,
    tgPhone: 'Phone number' as Text,
    tgCode: 'Login code' as Text,
    tgSentApp: 'Sent to your Telegram app.' as Text,
    tgSentSms: 'Sent by SMS.' as Text,
    tgChangeNumber: 'Change the number' as Text,
    tgPassword: 'Password' as Text,
    tgTwoStep: fn((hint) => (hint ? `Two-step verification is on. Hint: ${hint}.` : 'Two-step verification is on.')),
    tgSendCode: 'Send code' as Text,
    tgConnected: fn((name) => (name ? `Telegram connected (${name}).` : 'Telegram connected.')),

    // Duration choices: DurationDialog, DurationPicker, MinutesChoice, CustomChoice (arg: a duration)
    custom: 'Custom' as Text,
    none: 'None' as Text,
    customDuration: 'Custom duration' as Text,
    set: 'Set' as Text,
    days: 'Days' as Text,
    hours: 'Hours' as Text,
    minutes: 'Minutes' as Text,
    seconds: 'Seconds' as Text,
    addAmount: fn((what) => `Add ${what}`),
    removeAmount: fn((what) => `Remove ${what}`),
    pickDuration: 'Pick a duration' as Text,
    atMost: fn((d) => `At most ${d}.`),
    atLeast: fn((d) => `At least ${d}.`),
    random: 'Random' as Text,
    randomRange: 'Random range' as Text,
    shortest: 'Shortest' as Text,
    longest: 'Longest' as Text,
    shortestDuration: 'Shortest duration' as Text,
    longestDuration: 'Longest duration' as Text,

    // M3Player, UploadQueueList, lib/uploadQueue.ts (arg: a time, a size, a count, a name)
    ofTotal: fn((total) => `of ${total}`),
    playerLabel: 'Video player' as Text,
    playerErrorHint: "This video can't be played here." as Text,
    playerLoading: 'Loading the video' as Text,
    playerPlay: 'Play' as Text,
    playerPause: 'Pause' as Text,
    playerReplay: 'Replay' as Text,
    playerBack10: 'Back 10 seconds' as Text,
    playerForward10: 'Forward 10 seconds' as Text,
    playerBack10Short: 'Back 10 s' as Text,
    playerForward10Short: 'Forward 10 s' as Text,
    playerSeconds: fn((n) => `${n} s`),
    playerMute: 'Mute' as Text,
    playerUnmute: 'Unmute' as Text,
    playerVolume: 'Volume' as Text,
    playerSeek: 'Seek' as Text,
    playerSpeed: 'Speed' as Text,
    playerPlaybackSpeed: 'Playback speed' as Text,
    playerNormal: 'Normal' as Text,
    playerQuality: 'Quality' as Text,
    playerQualityIs: fn((q) => `Quality: ${q}`),
    playerAuto: 'Auto' as Text,
    playerUnknown: 'Unknown' as Text,
    playerPip: 'Picture in picture' as Text,
    playerLeavePip: 'Leave picture in picture' as Text,
    playerFullscreen: 'Full screen' as Text,
    playerLeaveFullscreen: 'Leave full screen' as Text,
    playerRetry: 'Retry' as Text,
    uploadFiles: fn((n) => (n === '1' ? '1 file' : `${n} files`)),
    uploadAdding: fn((files) => `Adding ${files}`),
    uploadPausedTitle: fn((files) => `${files} paused`),
    uploadNotAdded: fn((files) => `${files} not added`),
    uploadAdded: fn((files) => `${files} added`),
    uploadAlreadyThereCount: fn((n) => `${n} already there`),
    uploadWaiting: fn((size) => `Waiting, ${size}`),
    uploadWaitsConnection: 'Waits for the connection' as Text,
    uploadPreparing: 'Making the thumbnail' as Text,
    uploadChecking: 'Checking' as Text,
    uploadAlreadyThere: 'Already there' as Text,
    uploadPaused: fn((progress) => `Paused, ${progress}`),
    uploadSaving: fn((progress) => `Saving, ${progress}`),
    uploadNeedsFile: 'Needs the file' as Text,
    uploadPauseAll: 'Pause all' as Text,
    uploadResumeAll: 'Resume all' as Text,
    uploadRetryFailed: 'Retry failed' as Text,
    uploadChooseFiles: 'Choose files' as Text,
    uploadChooseFile: 'Choose the file' as Text,
    uploadRetry: 'Retry' as Text,
    uploadStop: 'Stop' as Text,
    uploadRemove: 'Remove' as Text,
    uploadProgressOf: fn((name) => `Upload of ${name}`),
    uploadTotal: 'Upload progress' as Text,
};

export type KitTextKey = keyof typeof texts;

export function setKitText(over: Partial<Record<KitTextKey, Text>>) {
    Object.assign(texts, over);
}

export function kt(key: KitTextKey, arg?: string): string {
    const v = texts[key];
    return typeof v === 'function' ? v(arg) : v;
}
