export type AppRoute = "/" | "/editor" | "/variants" | "/style";

export type WizardStepId =
  | "basics"
  | "summary"
  | "education"
  | "experience"
  | "projects"
  | "skills"
  | "extra"
  | "style"
  | "review";

export const VALID_WIZARD_STEPS: readonly WizardStepId[] = [
  "basics",
  "summary",
  "education",
  "experience",
  "projects",
  "skills",
  "extra",
  "style",
  "review",
];

export interface RouteState {
  route: AppRoute;
  step: WizardStepId | null;
}

const VALID_ROUTES = new Set<AppRoute>(["/", "/editor", "/variants", "/style"]);

export function parseLocation(
  pathname = window.location.pathname,
  search = window.location.search
): RouteState {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
  const route: AppRoute = VALID_ROUTES.has(normalized as AppRoute)
    ? (normalized as AppRoute)
    : "/";

  const params = new URLSearchParams(search);
  const rawStep = params.get("step");
  const step: WizardStepId | null =
    rawStep && (VALID_WIZARD_STEPS as readonly string[]).includes(rawStep)
      ? (rawStep as WizardStepId)
      : null;

  return { route, step };
}

export function buildHref(route: AppRoute, step?: WizardStepId | null): string {
  if (route === "/editor" && step) {
    return `/editor?step=${encodeURIComponent(step)}`;
  }
  return route;
}

export function navigateTo(
  route: AppRoute,
  options: { step?: WizardStepId | null; replace?: boolean } = {}
): RouteState {
  const href = buildHref(route, options.step);
  const currentHref = `${window.location.pathname}${window.location.search}`;
  if (currentHref !== href) {
    if (options.replace) {
      window.history.replaceState(null, "", href);
    } else {
      window.history.pushState(null, "", href);
    }
  }
  return { route, step: options.step ?? null };
}
