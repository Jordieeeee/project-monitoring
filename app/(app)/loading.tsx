import { BrandedLoader } from "@/components/branded-loader";

/**
 * Shared loading state for authenticated routes without their own skeleton,
 * including `/projects/[id]/edit`. The route boundary renders before user
 * authorization; each protected page still checks access independently.
 */
export default function AppLoading() {
	return <BrandedLoader label="Loading…" />;
}
