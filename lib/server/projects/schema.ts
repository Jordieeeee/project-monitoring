import "server-only";
import { z } from "zod";
import { parsePesoInput } from "@/lib/money";
import { toUtcDate } from "@/lib/periods";
export type ProjectInput = { name: string; location: string; contractor: string; budget: string; startDate: Date; targetCompletionDate: Date };
export type ParseFailure = { ok: false; formErrors: string[]; fieldErrors: Record<string, string[]> };
export type ParseResult = { ok: true; data: ProjectInput } | ParseFailure;
const schema = z.object({
 name: z.string().trim().min(3, "Project name must be at least 3 characters.").max(200),
 location: z.string().trim().min(3, "Location is required (barangay or area).").max(200),
 contractor: z.string().trim().min(2, "Contractor is required.").max(200),
 budget: z.string(), startDate: z.string(), targetCompletionDate: z.string(), baseline: z.string(),
}).superRefine((raw, ctx) => {
 const budget = parsePesoInput(raw.budget);
 if (!budget.ok) ctx.addIssue({ code: "custom", path: ["budget"], message: budget.error });
 const start = toUtcDate(raw.startDate), end = toUtcDate(raw.targetCompletionDate);
 if (!start) ctx.addIssue({ code: "custom", path: ["startDate"], message: "Enter a valid start date." });
 if (!end) ctx.addIssue({ code: "custom", path: ["targetCompletionDate"], message: "Enter a valid target completion date." });
 if (start && end && end <= start) ctx.addIssue({ code: "custom", path: ["targetCompletionDate"], message: "Target completion must be after the start date." });
 // Old clients cannot mutate retained percentage baselines.
 if (raw.baseline.trim() && raw.baseline.trim() !== "[]") ctx.addIssue({ code: "custom", path: ["baseline"], message: "Historical baselines are locked. Progress Updates has been retired." });
}).transform((raw): ProjectInput => {
 const budget = parsePesoInput(raw.budget);
 return { name: raw.name, location: raw.location, contractor: raw.contractor, budget: budget.ok ? budget.value : "0.00", startDate: toUtcDate(raw.startDate)!, targetCompletionDate: toUtcDate(raw.targetCompletionDate)! };
});
export function parseProjectForm(form: FormData): ParseResult {
 const result = schema.safeParse(Object.fromEntries(["name", "location", "contractor", "budget", "startDate", "targetCompletionDate", "baseline"].map(key => [key, form.get(key) ?? ""])));
 if (result.success) return { ok: true, data: result.data };
 const errors=z.flattenError(result.error);
 return { ok: false, formErrors: errors.formErrors, fieldErrors: errors.fieldErrors as Record<string,string[]> };
}
