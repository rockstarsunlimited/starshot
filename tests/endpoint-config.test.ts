import { describe, expect, test } from "bun:test";
import { normalizeCustomDomain, normalizePublicBaseUrl, validateEndpointConfiguration } from "../scripts/endpoint-config";

describe("endpoint configuration", () => {
  test("accepts either a hostname or URL for a custom domain", () => {
    expect(normalizePublicBaseUrl("starshots.sddn.me", "custom-domain")).toBe("https://starshots.sddn.me");
    expect(normalizePublicBaseUrl("https://starshots.sddn.me/", "custom-domain")).toBe("https://starshots.sddn.me");
  });

  test("normalizes a custom-domain route to a hostname", () => {
    expect(normalizeCustomDomain("https://starshots.sddn.me/")).toBe("starshots.sddn.me");
  });

  test("rejects the duplicated scheme that produced a route named https", () => {
    expect(() => normalizePublicBaseUrl("https://https://starshots.sddn.me", "custom-domain")).toThrow("more than one URL scheme");
  });

  test("blocks malformed endpoint configuration before deployment", () => {
    const wrangler = 'PUBLIC_BASE_URL = "https://https://starshots.sddn.me/"\n\n[[routes]]\npattern = "https"\ncustom_domain = true\n';
    const profile = 'PUBLIC_BASE_URL="https://https://starshots.sddn.me/"\nSTARSHOT_UPLOAD_URL="https://https://starshots.sddn.me/upload"\n';
    const issues = validateEndpointConfiguration(wrangler, profile);
    expect(issues.join("\n")).toContain("more than one URL scheme");
    expect(issues.join("\n")).toContain('route is invalid ("https")');
  });
});
