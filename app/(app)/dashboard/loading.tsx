import { BrandedLoader } from "@/components/branded-loader";

/**
 * Loading state for the portfolio dashboard.
 *
 * This replaced a layout-mirroring skeleton. The product now shows ONE loading
 * treatment on every route and for every role — the District's seal with its
 * progress ring — so a user never has to work out whether a half-drawn screen
 * is loading or broken. The trade is real and was made deliberately: a
 * skeleton conveys the shape of what is coming and holds the layout still,
 * which a centred indicator cannot. The skeleton this replaced is in git.
 */
export default function Loading() {
	return <BrandedLoader label="Loading the monitoring dashboard…" />;
}
