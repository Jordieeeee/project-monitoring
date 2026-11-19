import type { DocumentCategory, DocumentState } from "@prisma/client";
export const DOCUMENT_UPLOAD_ROLES = ["ADMIN", "GM", "FINANCE"] as const;
export function canUploadDocuments(role: string, projectStatus?: string) {
  return DOCUMENT_UPLOAD_ROLES.some(allowed => allowed === role) && projectStatus !== "ARCHIVED";
}
export const DOCUMENT_STATE_LABELS: Record<DocumentState, string> = {
  READY: "Available", PENDING: "Processing", QUARANTINED: "Awaiting safety check", MISSING: "File unavailable", FAILED: "Upload failed",
};
export function fileTypeLabel(mimeType: string): string {
  return ({ "application/pdf": "PDF", "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint", "application/zip": "ZIP" } as Record<string,string>)[mimeType] ?? "File";
}
/** Types the local extractor can describe. Anything else starts UNAVAILABLE rather than queueing a job that must fail. */
export function canDescribe(mimeType: string): boolean {
  return mimeType === "application/pdf" || mimeType.startsWith("image/")
    || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    || mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
}
/** Opened in the browser by View; everything else downloads. Mirrors the delivery route. */
export function opensInBrowser(mimeType: string): boolean {
  return mimeType === "application/pdf" || mimeType.startsWith("image/");
}
export const DOCUMENT_CATEGORIES: Record<DocumentCategory, string> = {
  CONTRACTS: "Contracts",
  PLANS: "Plans",
  REPORTS: "Reports",
  PHOTOS: "Photos",
  OTHER: "Other documents",
};
export const CATEGORY_FOLDERS: Record<DocumentCategory, string> = {
  CONTRACTS: "Contracts",
  PLANS: "Plans",
  REPORTS: "Reports",
  PHOTOS: "Photos",
  OTHER: "Other_Documents",
};
export function documentCategory(value: string): DocumentCategory | null {
  return Object.hasOwn(DOCUMENT_CATEGORIES, value)
    ? (value as DocumentCategory)
    : null;
}

export const FILE_TYPES = {
  PDF: { label: "PDF", mimes: ["application/pdf"] },
  WORD: { label: "Word (DOCX)", mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
  EXCEL: { label: "Excel (XLSX)", mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] },
  IMAGES: { label: "Images (JPG, JPEG, PNG, WebP)", mimes: ["image/jpeg", "image/png", "image/webp"] },
  POWERPOINT: { label: "PowerPoint (PPTX)", mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"] },
  ZIP: { label: "ZIP archives", mimes: ["application/zip"] },
} as const;
export type FileType = keyof typeof FILE_TYPES;
export function fileType(value: string): FileType | null {
  const key = value.toUpperCase();
  return Object.hasOwn(FILE_TYPES, key) ? key as FileType : null;
}
export function fileTypeFolder(mime: string): string {
  return Object.entries(FILE_TYPES).find(([, value]) => (value.mimes as readonly string[]).includes(mime))?.[0] ?? "Other_Files";
}
