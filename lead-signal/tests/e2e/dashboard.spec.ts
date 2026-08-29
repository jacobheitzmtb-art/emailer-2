import { expect, test } from "@playwright/test";
import path from "node:path";

test("imports leads and keeps email approval local", async ({ page }) => {
  await page.route("**/api/discover", async (route) => {
    const payload = route.request().postDataJSON();
    expect(payload).toEqual({ category: "dentistry", location: "Austin, TX", limit: 5 });
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        imported: 0,
        duplicates: 0,
        eligible: 0,
        matched: 12,
        location: "Austin, Travis County, Texas, United States",
        cached: false,
        ids: [],
      }),
    });
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Service-business lead scanner" })).toBeVisible();
  await expect(page.getByText("Northstar Plumbing").first()).toBeVisible();
  await expect(page.getByLabel("Market")).toHaveValue("Austin, TX");
  await expect(page.getByRole("button", { name: "Find & scan" })).toBeEnabled();

  await page.getByLabel("Business type").selectOption("dentistry");
  await page.getByLabel("Market").fill("Austin, TX");
  await page.getByRole("button", { name: "Find & scan" }).click();
  await expect(page.getByText(/Found 12 map listings/)).toBeVisible();

  await page.getByRole("button", { name: /Approval queue/ }).click();
  await expect(page.getByText("Approval is simulated")).toBeVisible();
  await page.getByRole("button", { name: /Approve locally/ }).click();
  await expect(page.getByText(/No email was sent/)).toBeVisible();

  await page.getByRole("button", { name: /Pipeline/ }).click();
  await page
    .getByLabel("Choose business website CSV")
    .setInputFiles(path.resolve(process.cwd(), "public/sample-leads.csv"));
  await expect(page.getByText(/Imported 2 businesses/)).toBeVisible();
  await expect(page.getByText("Example Home Services").first()).toBeVisible();
});
