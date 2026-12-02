// The types of a browser page and of a place on it.
import type { Locator, Page } from "@playwright/test";
// Playwright's expect, and a line in the running test's [RESULT] block.
import { expect, fact } from "../fixtures/resultBlock";
// The demo people, the passwords, and a unique email. None of these calls the
// API: they are plain values.
import { DEMO, DEMO_PASSWORD, PASSWORD, uniqueEmail } from "./bank";

// Helpers for the UI-only bank specs (md/plans/ui-only-tests-plan.md, Part A).
// Each one does what a person does, through the page: it fills a form, clicks
// and reads the screen. None of them calls the API, so a spec tagged
// @ui-only can use any of them (tests/e2e/infra/ui-only-specs.spec.ts checks
// this file too).

// One of the customer's accounts, as the Bank page shows it.
export interface AccountOnPage {
  id: string;
  name: string;
  number: string;
  balance: string;
}

// Signs up a new customer with the Sign up form, with a unique email and the
// shared test password. The page lands on the profile with its welcome, signed
// in as that customer. Returns the email.
export async function signUpWithForm(
  page: Page,
  fullName: string,
): Promise<string> {
  const email = uniqueEmail("ui");
  // The form's five fields, then Create account.
  await page.goto("/app/signup");
  await page.getByTestId("signup-fullName").fill(fullName);
  await page.getByTestId("signup-email").fill(email);
  await page.getByTestId("signup-password").fill(PASSWORD);
  await page.getByTestId("signup-confirmPassword").fill(PASSWORD);
  await page.getByTestId("signup-acceptTerms").check();
  await page.getByTestId("signup-submit").click();
  // The profile says welcome: the account exists and this page is signed in.
  await expect(
    page.getByTestId("profile-welcome"),
    `the new customer ${fullName} is welcomed on the profile`,
  ).toBeVisible();
  fact("customer", email);
  return email;
}

// Signs in with the Log in form. The page lands on the profile, which names
// the email. The password defaults to the one every test customer gets.
export async function signInWithForm(
  page: Page,
  email: string,
  password = PASSWORD,
): Promise<void> {
  await page.goto("/app/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
  await expect(
    page.getByTestId("profile-email"),
    `the profile shows ${email} signed in`,
  ).toHaveText(email);
  fact("signed in", email);
}

// Logs out from the account menu on the top bar, then checks the menu offers
// Log in again (signed out), and closes it.
export async function logOutWithMenu(page: Page): Promise<void> {
  await page.getByTestId("account-menu-trigger").click();
  await page.getByTestId("account-menu-logout").click();
  await page.getByTestId("account-menu-trigger").click();
  await expect(
    page.getByTestId("account-menu-login"),
    "the menu offers Log in again: signed out",
  ).toBeVisible();
  await page.keyboard.press("Escape");
  fact("logged out", "from the account menu");
}

// Signs in as one of the bank's demo staff with the same Log in form:
// Support (sam@) by default, or Admin (alex@). The Support inbox and the
// restock panel are for these roles, not for the back-office demo staff on
// /app/account.
export async function signInStaffWithForm(
  page: Page,
  email: string = DEMO.support,
): Promise<void> {
  await signInWithForm(page, email, DEMO_PASSWORD);
}

// The signed-in customer's accounts, read from the Bank page's cards in the
// order shown (Checking first, then Savings, for a new customer).
export async function accountsOnPage(page: Page): Promise<AccountOnPage[]> {
  await page.goto("/app/bank");
  const cards = page.locator('[data-testid^="bank-account-card-"]');
  // Wait for the first card, then read every card.
  await expect(cards.first(), "the Bank page shows the accounts").toBeVisible();
  const accounts: AccountOnPage[] = [];
  for (const card of await cards.all()) {
    const testId = (await card.getAttribute("data-testid")) ?? "";
    const id = testId.replace("bank-account-card-", "");
    accounts.push({
      id,
      name: await page.getByTestId(`account-name-${id}`).innerText(),
      number: await page.getByTestId(`account-number-${id}`).innerText(),
      balance: await page.getByTestId(`account-balance-${id}`).innerText(),
    });
  }
  fact(
    "accounts",
    accounts.map((a) => `${a.name} ${a.number} ${a.balance}`),
  );
  return accounts;
}

// Staff, on Bank users: search one customer by email and return their user id,
// read from their row's test id. The page must be signed in as staff.
export async function findOnBankUsers(
  page: Page,
  email: string,
): Promise<string> {
  await page.goto("/app/admin/users");
  await page.getByTestId("admin-search").fill(email);
  const row = page.locator('[data-testid^="admin-row-"]');
  await expect(row, `Bank users finds one row for ${email}`).toHaveCount(1);
  const id = await idFromTestId(row, "admin-row-");
  fact("userId", id);
  return id;
}

// Money as the pages print it in dollars ("$1,250.50", "-$300.25") back in
// cents, so a test can work out the next balance from the one on screen
// instead of a number written into the test.
export function centsOf(text: string): number {
  const negative = text.trim().startsWith("-");
  const digits = text.replace(/[^0-9.]/g, "");
  const cents = Math.round(Number(digits) * 100);
  if (!Number.isFinite(cents) || digits === "") {
    throw new Error(`"${text}" is not an amount of money`);
  }
  return negative ? -cents : cents;
}

// The id at the end of a row's or link's test id, like "outgoing-row-<id>".
export async function idFromTestId(
  locator: Locator,
  prefix: string,
): Promise<string> {
  const testId = (await locator.getAttribute("data-testid")) ?? "";
  return testId.slice(prefix.length);
}
