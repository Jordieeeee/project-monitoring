import { BrandedLoader } from "@/components/branded-loader";

/**
 * Root-level loading state, outside the app shell.
 *
 * This is what shows during the hop through `/` — which is now a redirect that
 * has to read the session before it knows where to send you — and while
 * `/login` is being fetched. There is no header or nav on screen at that point,
 * so it fills the viewport rather than a routed area.
 */
export default function RootLoading() {
	return <BrandedLoader fill="screen" label="Loading…" />;
}
