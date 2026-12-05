// Where a native app's new versions come from (lib/appUpdate.ts runs the checks for About): the
// types an update source fills in, and `githubReleaseUpdater`, the latest release of a GitHub
// repository with an asset to install (an .apk) found by its name. No Vue here: node tests import it.

/** What a check found. */
export type AppUpdateFound =
    /** Nothing newer than this version */
    | { state: 'latest' }
    /** A newer version: `asset` can be installed by the app, `page` opened to get it by hand */
    | { state: 'available'; version: string; asset?: string; page?: string }
    /** The source can't be read from the app (a private repository, no network): `page` to look */
    | { state: 'unreachable'; page?: string };

export interface AppUpdater {
    /** Looks for a newer version than the running one. Throws when the check itself failed */
    check(): Promise<AppUpdateFound>;
    /** Gets the version `check` found: downloads and installs it, or opens its page */
    install(found: Extract<AppUpdateFound, { state: 'available' }>): Promise<void>;
    /** Opens a page in the phone's browser (a release page). Default: `window.open` */
    open?(url: string): void | Promise<void>;
}

/**
 * Compares two versions ("1.2.10", "v1.3.0"): negative when `a` is older, 0 when the same, positive
 * when newer. A missing part counts as 0; a pre-release ("1.3.0-beta") is older than its release.
 */
export function compareVersions(a: string, b: string): number {
    const split = (v: string) => {
        const [core = '', pre = ''] = v.trim().replace(/^v/i, '').split('-', 2);
        return { parts: core.split('.').map((n) => Number.parseInt(n, 10) || 0), pre };
    };
    const x = split(a);
    const y = split(b);
    for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
        const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
        if (d) return d;
    }
    if (x.pre === y.pre) return 0;
    if (!x.pre) return 1;
    if (!y.pre) return -1;
    return x.pre < y.pre ? -1 : 1;
}

export interface GithubReleaseOptions {
    /** "owner/name" */
    repo: string;
    /** The running version (appVersion() from lib/version.ts) */
    current: string;
    /** Which asset is the app: a pattern on its file name. Default: the first .apk */
    asset?: RegExp;
    /** Downloads and installs the asset (the native side). Without it, the release page opens */
    install?: (assetUrl: string, version: string) => Promise<void>;
    /** Opens a page in the phone's browser. Default: `window.open` */
    open?: (url: string) => void | Promise<void>;
    /** For tests: the fetch to use */
    fetch?: typeof fetch;
}

interface GithubRelease {
    tag_name?: string;
    html_url?: string;
    assets?: { name?: string; browser_download_url?: string }[];
}

/**
 * The latest release of a GitHub repository as the app's update source. A public repository answers
 * without a token; a private one answers 404 to everyone not signed in, so the check says
 * "unreachable" and About offers to open the releases page (GitHub's own sign-in in the browser).
 */
export function githubReleaseUpdater(o: GithubReleaseOptions): AppUpdater {
    const page = `https://github.com/${o.repo}/releases/latest`;
    const open = o.open;
    return {
        open,
        async check() {
            const get = o.fetch ?? fetch;
            let res: Response;
            try {
                res = await get(`https://api.github.com/repos/${o.repo}/releases/latest`, {
                    headers: { Accept: 'application/vnd.github+json' },
                });
            } catch {
                return { state: 'unreachable', page };
            }
            // 404: private (or no release yet); 403: the hourly limit for unsigned requests
            if (!res.ok) return { state: 'unreachable', page };
            const rel = (await res.json()) as GithubRelease;
            const version = (rel.tag_name ?? '').replace(/^v/i, '');
            if (!version || compareVersions(version, o.current) <= 0) return { state: 'latest' };
            const pattern = o.asset ?? /\.apk$/i;
            const asset = rel.assets?.find((a) => a.name && pattern.test(a.name))?.browser_download_url;
            return { state: 'available', version, asset, page: rel.html_url || page };
        },
        async install(found) {
            if (o.install && found.asset) return o.install(found.asset, found.version);
            const url = found.page ?? page;
            if (open) await open(url);
            else window.open(url, '_blank', 'noopener');
        },
    };
}
