import { expect, test } from "@playwright/test";

test.describe("StudyYatra Authentication & Onboarding E2E", () => {
  test("email + password signup, verification, login, onboarding, session persistence, and logout", async ({
    page,
    request,
  }) => {
    // 1. Signup on /signup
    await page.goto("/signup");
    await expect(
      page.getByRole("heading", { name: /Book Your StudyYatra Rail Pass/i }),
    ).toBeVisible();

    await page.getByLabel("Full Name").fill("Aarav Sharma");
    await page.getByLabel("MSOT Email").fill("aarav.e2e@msot.studyyatra.in");
    await page.getByLabel(/Password/i).fill("StrongRailPass123!");
    await page.getByRole("button", { name: /Create Account/i }).click();

    await expect(page.getByRole("status")).toContainText(/Account created/i);

    // 2. Fetch verification token dispatched to CapturingMailer and verify on /login
    const tokenRes = await request.get("http://127.0.0.1:4101/last-verification-token");
    const tokenBody = (await tokenRes.json()) as { email: string; token: string };
    expect(tokenBody.email).toBe("aarav.e2e@msot.studyyatra.in");

    await page.goto(`/login?verifyToken=${encodeURIComponent(tokenBody.token)}`);
    await expect(page.getByRole("status")).toContainText(/Email verified/i);

    // 3. Login with email + password -> redirects to /onboarding
    await page.getByLabel("MSOT Email").fill("aarav.e2e@msot.studyyatra.in");
    await page.getByLabel("Password").fill("StrongRailPass123!");
    await page.getByRole("button", { name: /^Sign In$/i }).click();

    await page.waitForURL("**/onboarding");
    await expect(page.getByRole("heading", { name: /Set Up Your StudyYatra Pass/i })).toBeVisible();

    // 4. Complete onboarding: campus, section, alias, anonymous mode, and 3-stop tour
    await page.getByRole("textbox", { name: "Railway Display Alias" }).fill("Deccan E2E Sprinter");
    await page.getByLabel(/Enable Anonymous Mode/i).check();

    // Advance through 3-stop tour
    await page.getByRole("button", { name: /Next Tour Stop/i }).click();
    await page.getByRole("button", { name: /Next Tour Stop/i }).click();
    await page.getByRole("button", { name: /Complete Check-In & Board Train/i }).click();

    await page.waitForURL("http://localhost:3100/");
    await expect(page.getByText(/Boarded as/i)).toBeVisible();
    await expect(page.getByText(/Deccan E2E Sprinter/i)).toBeVisible();
    await expect(page.getByText(/Anonymous Mode On/i)).toBeVisible();

    // 5. Session persists across reload via httpOnly cookie
    await page.reload();
    await expect(page.getByText(/Deccan E2E Sprinter/i)).toBeVisible();

    // 6. Sign out clears session
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page.getByRole("link", { name: /Sign In/i })).toBeVisible();
  });

  test("Google-mock OAuth login via Auth.js bridges to onboarding and station lobby", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Continue with Google/i }).click();

    // Auth.js redirects through local OIDC server -> /api/auth/bridge -> /onboarding
    await page.waitForURL("**/onboarding", { timeout: 20_000 });
    await expect(page.getByText(/meera\.patel@msot\.studyyatra\.in/i)).toBeVisible();

    await page.getByRole("textbox", { name: "Railway Display Alias" }).fill("Meera Express");
    await page.getByRole("button", { name: /Next Tour Stop/i }).click();
    await page.getByRole("button", { name: /Next Tour Stop/i }).click();
    await page.getByRole("button", { name: /Complete Check-In & Board Train/i }).click();

    await page.waitForURL("http://localhost:3100/");
    await expect(page.getByText(/Boarded as/i)).toBeVisible();
    await expect(page.getByText(/Meera Patel/i)).toBeVisible();
  });
});
