export type EndpointMode = "custom-domain" | "workers-dev";

function parseHttpUrl(value: string): URL {
  if (/^https?:\/\/https?:\/\//i.test(value)) throw new Error("contains more than one URL scheme");
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("must use http:// or https://");
  if (!url.hostname || ["http", "https"].includes(url.hostname.toLowerCase())) throw new Error("has an invalid hostname");
  if (url.hostname.includes("your-")) throw new Error("still contains a placeholder hostname");
  return url;
}

export function normalizePublicBaseUrl(value: string, mode: EndpointMode): string {
  const input = value.trim();
  const candidate = mode === "custom-domain" && !/^[a-z][a-z\d+.-]*:\/\//i.test(input)
    ? `https://${input}`
    : input;
  try {
    const url = parseHttpUrl(candidate);
    if (url.username || url.password || url.search || url.hash) throw new Error("must not contain credentials, a query, or a fragment");
    if (mode === "custom-domain" && (url.port || !["", "/"].includes(url.pathname))) {
      throw new Error("custom domains must not contain a port or path");
    }
    return url.origin + (mode === "workers-dev" && url.pathname !== "/" ? url.pathname.replace(/\/$/, "") : "");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid public endpoint "${value}": ${reason}.`);
  }
}

export function normalizeCustomDomain(value: string): string {
  const publicUrl = normalizePublicBaseUrl(value, "custom-domain");
  return new URL(publicUrl).hostname;
}

export function validateEndpointConfiguration(wrangler: string, profile: string): string[] {
  const issues: string[] = [];
  const routePattern = wrangler.match(/^\[\[routes\]\]\r?\npattern = "([^"]*)"\r?\ncustom_domain = true$/m)?.[1];
  if (routePattern) {
    try {
      const normalized = normalizeCustomDomain(routePattern);
      if (normalized !== routePattern) issues.push(`Worker custom-domain route must be a hostname, found "${routePattern}"`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      issues.push(`Worker custom-domain route is invalid ("${routePattern}"): ${reason}`);
    }
  }
  for (const [label, source, pattern] of [
    ["Wrangler PUBLIC_BASE_URL", wrangler, /^PUBLIC_BASE_URL = "([^"]*)"$/m],
    ["Profile PUBLIC_BASE_URL", profile, /^PUBLIC_BASE_URL="([^"]*)"$/m],
    ["Profile STARSHOT_UPLOAD_URL", profile, /^STARSHOT_UPLOAD_URL="([^"]*)"$/m],
  ] as const) {
    const value = source.match(pattern)?.[1];
    if (!value) continue;
    try {
      parseHttpUrl(value);
    } catch (error) {
      issues.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return issues;
}
