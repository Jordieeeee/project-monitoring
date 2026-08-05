import { BrandedLoader } from "@/components/branded-loader";

/**
 * Loading state for every authenticated route that does not declare its own.
 *
 * In practice that is the forms — `/projects/new`, `/projects/[id]/edit`,
 * `/reports/new`, `/reports/[id]/edit` — plus anything added later before it
 * gets a `loading.tsx` of its own. Every other route now renders the same
 * `BrandedLoader`, so the treatment is identical wherever a screen is waiting.
 *
 * This applies to every ROLE, not just administrators: `loading.tsx` is a
 * route-level boundary, resolved before any query runs and before
 * `getCurrentUser()` is consulted, so ADMIN, GM, SLW_SUBMITTER and TWD_VIEWER
 * all see it on the same routes.
 */
export default function AppLoading() {
	return <BrandedLoader label="Loading…" />;
}
