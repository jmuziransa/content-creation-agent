// Server wrapper: auth pages render client-side only (they read
// window.location at render time for tokens/returnTo).
import Page from "./client";

export const dynamic = "force-dynamic";

export default Page;
