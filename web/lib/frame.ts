// Inside a frame (the Launcher: only it may frame the app). A cross-origin parent throws on
// `window.top` access in some browsers: that is a frame too.
export function isFramed() {
    try {
        return window.top !== window.self;
    } catch {
        return true;
    }
}
