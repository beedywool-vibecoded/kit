// The encrypted media pipeline, optional: an app keeping people's photos and videos on their own
// Google Drive, Telegram or Nextcloud (Frames, Stash) imports this module, with ../storage for the
// connections. Files are encrypted chunk by chunk with a key of their own (crypto.ts), go to the
// account's favorite storage or the next one (backends/), arrive in pieces (upload.ts, writer.ts)
// and are served back by byte range (reader.ts, serve.ts), only ever passing through memory. The
// app keeps its own table: it maps a row to a StoredFile (file.ts) and stores what upload.ts returns.
// Nothing here touches the database or the environment at import.
export { configureMedia, mediaOptions, type MediaOptions } from './options.ts';
export type { StoredFile, ServedFile } from './file.ts';
export {
    CHUNK,
    ENC_CHUNK,
    chunkCount,
    chunkOf,
    encSize,
    encSpan,
    newFileKey,
    wrapKey,
    unwrapKey,
    encryptChunk,
    decryptChunk,
    encryptRun,
    type FileKey,
} from './crypto.ts';
export {
    registerBackend,
    setBackendOrder,
    isBackend,
    backendOf,
    favoriteOf,
    setFavorite,
    connectedNow,
    storageOrder,
    hasStorage,
    storageOwners,
    beginRemote,
    storeWhole,
    readRemote,
    removeRemote,
    type Backend,
    type BackendId,
    type BuiltinBackend,
    type PushResult,
    type UploadState,
} from './backends/index.ts';
export { driveBackend, drivePush } from './backends/drive.ts';
export { telegramBackend, tgLimits, TG_PART } from './backends/telegram.ts';
export { nextcloudBackend, NC_MIN_CHUNK, NC_MAX_CHUNKS } from './backends/nextcloud.ts';
export { rangeBody } from './backends/range-body.ts';
export { cacheMax, cacheGet, cacheHas, cachePut, cacheUsed, cacheDrop } from './cache.ts';
export { plainChunks, readWhole, parseRange } from './reader.ts';
export { pushPiece, pushFirstOrMove, forgetPiece } from './writer.ts';
export { sendFile, sendThumb, disposition, SLICE, type SendOptions } from './serve.ts';
export { thumbMime, sealThumb, openThumb, THUMB_MAX } from './thumbs.ts';
export {
    PIECE,
    kindOf,
    checkSize,
    cleanFileName,
    newUid,
    openUpload,
    receivePiece,
    checkComplete,
    saveWhole,
    removeFile,
    type OpenedUpload,
    type UploadRow,
    type PieceResult,
} from './upload.ts';
