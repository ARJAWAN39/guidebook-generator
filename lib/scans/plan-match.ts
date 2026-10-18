/**
 * Match a captured screen to the plan step that produced it.
 *
 * A title match must win before URL matching. Reactivated/cached plans get
 * frontend entry steps prepended, and those can carry a whole-site urlPath
 * such as "https://example.com" that every admin URL contains. Matching by
 * URL first would then attach every screenshot to the frontend step, leaving
 * later sections with no figures.
 */
export function matchPlanStep<T extends { title: string; urlPath: string }>(
  planSteps: T[],
  screen: { title: string; url: string },
): T | undefined {
  const title = screen.title.trim().toLowerCase();
  if (title) {
    const byTitle = planSteps.find((step) => step.title.trim().toLowerCase() === title);
    if (byTitle) return byTitle;
  }

  const url = screen.url.trim().toLowerCase();
  if (!url) return undefined;
  return planSteps.find((step) => {
    const planUrl = step.urlPath.trim().toLowerCase();
    if (!planUrl) return false;
    return planUrl.includes(url) || url.includes(planUrl);
  });
}
