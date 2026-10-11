/**
 * Abstract geometric wireframe pattern for the login split-screen panels.
 *
 * A sparse hexagonal-node network rendered as inline SVG. The pattern tiles
 * via `<pattern>` so it covers any container size without distortion.
 *
 * Two variants control stroke colour and opacity:
 *  - `dark`: shared foreground at 6% opacity
 *  - `light`: shared primary blue at 4% opacity
 *
 * The SVG is purely decorative (`aria-hidden`) and positioned absolutely so
 * it never affects layout or intercepts pointer events.
 */
export function GeometricPattern({
	variant,
	idPrefix = "geo",
	className,
}: {
	variant: "dark" | "light";
	idPrefix?: string;
	className?: string;
}) {
	const stroke =
		variant === "dark"
			? "color-mix(in srgb, var(--foreground) 6%, transparent)"
			: "color-mix(in srgb, var(--primary) 4%, transparent)";
	const dotFill =
		variant === "dark"
			? "color-mix(in srgb, var(--foreground) 8%, transparent)"
			: "color-mix(in srgb, var(--primary) 5%, transparent)";
	const patternId = `${idPrefix}-${variant}`;

	return (
		<svg
			aria-hidden="true"
			className={className}
			xmlns="http://www.w3.org/2000/svg"
			width="100%"
			height="100%"
			style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
		>
			<defs>
				<pattern
					id={patternId}
					x="0"
					y="0"
					width="400"
					height="346"
					patternUnits="userSpaceOnUse"
				>
					<path
						d="M200 0 L400 115 L400 346 L200 461 L0 346 L0 115 Z"
						fill="none"
						stroke={stroke}
						strokeWidth="1.5"
					/>
					<line x1="200" y1="0" x2="200" y2="346" stroke={stroke} strokeWidth="1" />
					<line x1="0" y1="115" x2="400" y2="346" stroke={stroke} strokeWidth="1" />
					<line x1="400" y1="115" x2="0" y2="346" stroke={stroke} strokeWidth="1" />

					<circle cx="200" cy="0" r="3" fill={dotFill} />
					<circle cx="400" cy="115" r="3" fill={dotFill} />
					<circle cx="400" cy="346" r="3" fill={dotFill} />
					<circle cx="200" cy="461" r="3" fill={dotFill} />
					<circle cx="0" cy="346" r="3" fill={dotFill} />
					<circle cx="0" cy="115" r="3" fill={dotFill} />
					<circle cx="200" cy="173" r="4" fill={dotFill} />
				</pattern>
			</defs>
			<rect width="100%" height="100%" fill={`url(#${patternId})`} />
		</svg>
	);
}
