// The connections (Google Drive, Telegram, Nextcloud), optional: an app that uses them imports this
// module and adds `telegram` (Telegram) and `undici` (Nextcloud) to its dependencies.
export { storageRouter, type Provider, type StorageOptions } from './routes.ts';
export { configureSecret, pickKey, secretKey, subKey, seal, unseal, sealText, unsealText, mac } from './secret.ts';
export { isPublicIp, parseServer, assertPublicHost, guardedLookup, BLOCKED } from './address.ts';
export {
    SCOPE as DRIVE_SCOPE,
    driveConfigured,
    driveAccount,
    driveFetch,
    driveAbout,
    driveRoot,
    driveFolder,
    drivePut,
    driveList,
    driveGet,
    driveDelete,
    driveMove,
    driveDeleteFolderIfEmpty,
    driveOwners,
    DRIVE_UNIT,
    startUpload,
    putRange,
    downloadRange,
    type DriveAccount,
    type DriveAbout,
    type DriveFile,
} from './drive.ts';
export {
    telegramConfigured,
    telegramClients,
    configureTelegram,
    telegramFiles,
    useTelegram,
    telegramOwners,
    telegramStatus,
    asFail as telegramFail,
    codeLimits as telegramCodeLimits,
    maskPhone,
    type TelegramStatus,
} from './telegram.ts';
export {
    tgError,
    type TgClient,
    type TgFactory,
    type TgUser,
    type TgChannel,
    type TgDocument,
} from './telegram-client.ts';
export {
    folder as nextcloudFolder,
    allowLocal as nextcloudAllowLocal,
    nextcloudFetch,
    nextcloudMkdir,
    nextcloudList,
    nextcloudUploads,
    nextcloudDestination,
    nextcloudSpace,
    nextcloudStatus,
    nextcloudOwners,
    listingText as nextcloudListingText,
    timing as nextcloudTiming,
    startLimit as nextcloudStartLimit,
    davUrl,
    type NextcloudStatus,
    type NextcloudFile,
} from './nextcloud.ts';
