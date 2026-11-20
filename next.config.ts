import type { NextConfig } from "next";

import { MAX_ATTACHMENT_BYTES } from "./lib/attachments";

const nextConfig: NextConfig = {
	/**
	 * The app's own folder. Without it Next looks upward for a lockfile, and a
	 * stray package-lock.json in a parent folder (one exists on the development
	 * Mac) makes every `next start` print a workspace-root warning. Every way
	 * this app is started (`npm run`, the Windows service, the systemd unit)
	 * runs from this folder.
	 */
	outputFileTracingRoot: process.cwd(),
	experimental: {
		serverActions: {
			/**
			 * Report attachments upload through a Server Action, whose request body
			 * defaults to 1 MB. This must stay ABOVE `MAX_ATTACHMENT_BYTES`: the
			 * limit applies to the raw multipart body, which adds boundaries and
			 * part headers on top of the file itself. 1 MB of headroom is far more
			 * than the 10–20 KB that overhead actually costs.
			 *
			 * Raising the file limit in `lib/attachments.ts` without raising this
			 * turns a clear "file too large" message into an opaque request
			 * failure, so the two are derived from one constant.
			 */
			bodySizeLimit: MAX_ATTACHMENT_BYTES + 1024 * 1024,
		},
		/**
		 * 🔴 The proxy (proxy.ts) buffers every request body it sees, and by
		 * default only the first 10 MB (found 2026-11-19). A 15 MB upload was
		 * silently truncated before the upload code ever saw it, so the
		 * advertised 20 MB limit could not be reached. Same derivation as above.
		 */
		proxyClientMaxBodySize: MAX_ATTACHMENT_BYTES + 1024 * 1024,
	},
};

export default nextConfig;
