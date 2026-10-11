const SERVER_FIELDS = new Set(["intent", "updatedAt", "operationId", "expectedVersion", "projectId", "reportId", "documentId", "milestoneId"]);
/** Compare editable fields, including custom date/location/baseline hidden inputs. */
export function formSnapshot(data: FormData): string {
  return JSON.stringify([...data].filter(([key]) => !SERVER_FIELDS.has(key)).map(([key, value]) => [key,
    typeof value === "string" ? value : value.name ? [value.name, value.size, value.lastModified] : null,
  ]));
}
