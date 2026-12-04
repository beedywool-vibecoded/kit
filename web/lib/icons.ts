// The icon registry. Material Symbols Rounded: each name maps to a ligature of the self-hosted font
// (a subset with exactly these glyphs, built by tools/build-icons.sh). The kit's own set is below;
// each app registers its own names once at install (`icons` in main.ts, from web/src/icons.ts) and
// may remap a kit name there (Escale's calendar is calendar_month). No icon is drawn in code: the
// only SVG entries are brand marks Material Symbols doesn't have (GitHub), from their official path.
//
// The build script reads names from this file and the app's icons.ts with one pattern:
// `    name: 'ligature',` on its own line. Keep that shape.
export const BASE_ICONS = {
    // Navigation (filled when the section is the current one)
    home: 'home',
    gallery: 'widgets',
    settings: 'settings',
    profile: 'account_circle',
    person: 'person',
    personAdd: 'person_add',
    group: 'group',
    inbox: 'inbox',
    // Actions
    plus: 'add',
    minus: 'remove',
    edit: 'edit',
    remove: 'delete',
    check: 'check',
    close: 'close',
    back: 'arrow_back',
    more: 'more_vert',
    search: 'search',
    send: 'send',
    copy: 'content_copy',
    share: 'share',
    link: 'link',
    download: 'download',
    upload: 'upload',
    reset: 'refresh',
    sync: 'sync',
    external: 'open_in_new',
    logout: 'logout',
    drag: 'drag_indicator',
    tune: 'tune',
    random: 'shuffle',
    play: 'play_arrow',
    pause: 'pause',
    // Disclosure
    chevron: 'expand_more',
    chevronLeft: 'chevron_left',
    chevronRight: 'chevron_right',
    // Status
    alert: 'warning',
    info: 'info',
    done: 'check_circle',
    offline: 'cloud_off',
    bell: 'notifications',
    bellOn: 'notifications_active',
    bellOff: 'notifications_off',
    // Things
    list: 'list',
    label: 'label',
    image: 'image',
    calendar: 'event',
    clock: 'schedule',
    timer: 'timer',
    history: 'history',
    box: 'inventory_2',
    key: 'key',
    lock: 'lock',
    lockOpen: 'lock_open_right',
    pin: 'pin',
    fingerprint: 'fingerprint',
    shield: 'admin_panel_settings',
    storage: 'database',
    cloud: 'cloud',
    update: 'system_update',
    devices: 'devices',
    palette: 'palette',
    sun: 'light_mode',
    moon: 'dark_mode',
    clear: 'backspace',
    backspace: 'backspace',
    icon: 'interests',
    star: 'star',
    bolt: 'bolt',
    // Media (M3Player, UploadQueueList)
    replay: 'replay',
    skipBack: 'replay_10',
    skipForward: 'forward_10',
    rewind: 'fast_rewind',
    forward: 'fast_forward',
    volume: 'volume_up',
    volumeDown: 'volume_down',
    volumeOff: 'volume_off',
    speed: 'speed',
    quality: 'hd',
    pip: 'picture_in_picture_alt',
    fullscreen: 'fullscreen',
    fullscreenExit: 'fullscreen_exit',
    error: 'error',
    video: 'videocam',
    photo: 'image',
    fileAgain: 'upload_file',
    // MediaEditor: its tools, Markup, the element's options, the stage
    crop: 'crop',
    trim: 'content_cut',
    cover: 'wallpaper',
    filters: 'photo_filter',
    markup: 'stylus_note',
    undo: 'undo',
    redo: 'redo',
    arrowDrop: 'arrow_drop_down',
    rotateLeft: 'rotate_left',
    flip: 'flip',
    exposure: 'exposure',
    brightness: 'brightness_6',
    contrast: 'contrast',
    highlights: 'flare',
    shadows: 'tonality',
    saturation: 'invert_colors',
    warmth: 'thermostat',
    pen: 'stylus',
    highlighter: 'ink_highlighter',
    textFields: 'text_fields',
    addReaction: 'add_reaction',
    censor: 'visibility_off',
    title: 'title',
    subtitles: 'subtitles',
    topPanel: 'vertical_align_top',
    blur: 'blur_on',
    pixelate: 'grid_on',
    rectangle: 'rectangle',
    oval: 'circle',
    shapes: 'category',
    stamp: 'approval',
    artist: 'brush',
    block: 'block',
    alignLeft: 'format_align_left',
    alignCenter: 'format_align_center',
    alignRight: 'format_align_right',
    toFront: 'flip_to_front',
    toBack: 'flip_to_back',
} as const;

/** An icon drawn from a path: brand marks only (see above) */
export interface SvgIcon {
    path: string;
    viewBox?: string;
}
export type IconMap = Record<string, string | SvgIcon>;

// Apps add their names to the type once, in web/src/icons.ts:
//   export const ICONS = { parcel: 'package_2' } as const satisfies IconMap;
//   declare module '@beedywool/kit' { interface IconRegistry extends Record<keyof typeof ICONS, true> {} }
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface IconRegistry {}

export type IconName = keyof typeof BASE_ICONS | keyof IconRegistry;

const icons: IconMap = { ...BASE_ICONS };

// Called once at install, before the first render: the app's names, and its remaps of kit names
export function registerIcons(map: IconMap) {
    Object.assign(icons, map);
}

export function iconOf(name: string): string | SvgIcon | undefined {
    const icon = icons[name];
    if (icon === undefined && import.meta.env?.DEV) console.warn(`Icon "${name}" is not registered (web/src/icons.ts)`);
    return icon;
}
