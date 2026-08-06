import { BrandedLoader } from "@/components/branded-loader";

/**
 * One treatment on every route, per CLAUDE.md §10 — the label is
 * route-specific, the visual is not.
 */
export default function ForgotPasswordLoading() {
	return <BrandedLoader fill="screen" label="Loading password reset…" />;
}
