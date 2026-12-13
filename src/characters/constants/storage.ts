export const CHARACTER_STORAGE_KEY = 'nshrpg.characters.v1';
export const CHARACTER_STORAGE_SCHEMA_VERSION = 2;
export const SUPPORTED_STORAGE_SCHEMA_VERSIONS: ReadonlySet<number> = new Set([1, 2]);

export const MAX_STORED_CHARACTERS = 100;
export const MAX_TEXT_FIELD_LENGTH = 120;
export const MAX_CATALOG_ID_LENGTH = 160;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const DEFAULT_EXPORT_FILENAME_SLUG = 'nshrpg-character';

export type StorageErrorCode =
  | 'UNAVAILABLE'
  | 'READ_ERROR'
  | 'WRITE_ERROR'
  | 'DELETE_ERROR'
  | 'MISSING_NAME'
  | 'LIMIT_REACHED';
