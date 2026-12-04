import { resolveShortcutTarget } from "@/lib/scans/dal";

export const dynamic = "force-dynamic";

export default async function ScreenshotsShortcutPage() {
  return resolveShortcutTarget("screenshots");
}
