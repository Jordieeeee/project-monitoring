import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

import { APP_NAME } from "@/lib/constants";
import { THEME_BOOTSTRAP } from "@/lib/theme";

const geistSans = Geist({
	variable: "--font-geist-sans",
	subsets: ["latin"],
	display: "swap",
});

const geistMono = Geist_Mono({
	variable: "--font-geist-mono",
	subsets: ["latin"],
	display: "swap",
});

export const metadata: Metadata = {
	title: {
		default: APP_NAME,
		template: `%s · ${APP_NAME}`,
	},
	description:
		"Tanauan Water District's monitoring record for the water infrastructure works executed by South Luzon Water: progress reports, review decisions and the approved official record.",
	applicationName: APP_NAME,
	robots: { index: false, follow: false },
};

/**
 * `viewport-fit=cover` is what makes `env(safe-area-inset-*)` report real
 * numbers; without it iOS letterboxes the page and the insets are all zero, so
 * the sticky action bar on the submission form would sit under the home
 * indicator. `maximumScale` is deliberately NOT set: capping zoom is a WCAG
 * 1.4.4 failure, and a GM reading a variance figure on a phone may well want to
 * pinch in.
 */
export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	viewportFit: "cover",
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html
			lang="en"
			// The bootstrap script below sets `class` on this element before React
			// hydrates, which is a deliberate server/client mismatch.
			suppressHydrationWarning
			className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
		>
			<head>
				{/*
				  Applies the stored theme before first paint. Without this the page
				  renders light and then snaps to dark — a flash that reads as a defect
				  in a system whose whole claim is that it is precise.

				  🔴 A RAW INLINE `<script>`, AND `next/script` IS NOT AN ALTERNATIVE
				  HERE — verified against the served HTML, not assumed. `<Script
				  strategy="beforeInteractive">` does not emit this code inline; it
				  emits `(self.__next_s=self.__next_s||[]).push([...])`, a queue that
				  the Next runtime drains only once the framework bundle has loaded. The
				  theme would then be applied AFTER first paint, which is the flash this
				  exists to prevent. The strategy is built for third-party `src` scripts,
				  where "before interactive" means before hydration, not before paint.

				  🟡 React 19 logs "Encountered a script tag while rendering React
				  component" if its CLIENT renderer ever creates this element — during
				  hydration recovery, for instance. The warning is accurate about the
				  mechanism and inert in its consequence here: by the time any client
				  render happens the server-parsed copy has already run and set the
				  class, and every later change goes through `writeThemeChoice`. Do not
				  "fix" it by moving to `next/script`.
				*/}
				<script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
			</head>
			<body className="flex min-h-full flex-col">{children}</body>
		</html>
	);
}
