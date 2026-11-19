import "server-only";

/**
 * A document-storage failure whose message is safe to show the person who
 * caused it: a rejected upload, a full disk, or storage that is not reachable.
 * On its own it says nothing about whether any stored file is damaged.
 */
export class DocumentStorageError extends Error {}

/**
 * The storage volume IS reachable, but one stored file is absent, unsafe (a
 * symbolic link or invalid reference), or not the bytes that were recorded.
 *
 * Only this class may mark a version MISSING. The distinction exists because
 * the delivery route used to mark a version MISSING on any error at all, so an
 * unplugged drive or a permissions change flagged every file someone tried to
 * open, and each one then needed an operator to restore it by hand.
 */
export class StorageIntegrityError extends DocumentStorageError {}
