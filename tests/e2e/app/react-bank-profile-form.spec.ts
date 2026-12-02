// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// Sign-up through the form.
import { signUpWithForm } from "../../../framework/helpers/bankUi";

// The Edit profile form used only through the page
// (md/plans/ui-only-tests-plan.md, Part A5): Cancel keeps what was saved, and
// a country the bank refuses is named under its field. Saving and a bad phone
// are already covered by react-bank-accounts.spec.ts.

test.describe("Profile form (UI only)", { tag: "@ui-only" }, () => {
  // Changes typed and then cancelled are never saved.
  test("Cancel on Edit profile leaves the profile as it was", async ({
    page,
  }) => {
    expected(
      "name, phone and city typed, then Cancel: the profile keeps the sign-up name, Phone and City 'Not set', no 'saved' note, the same after a reload",
    );
    const name = "Steady Customer";

    await test.step("sign up with the form", async () => {
      await signUpWithForm(page, name);
      await expect(
        page.getByTestId("profile-city"),
        "a new profile has no city",
      ).toHaveText("Not set");
    });

    await test.step("open Edit profile and change three fields", async () => {
      await page.getByTestId("profile-edit-link").click();
      await expect(
        page.getByTestId("edit-profile-fullName"),
        "the form starts with the saved name",
      ).toHaveValue(name);
      await page.getByTestId("edit-profile-fullName").fill("Changed Mind");
      await page.getByTestId("edit-profile-phone").fill("+1 555 0100");
      await page.getByTestId("edit-profile-city").fill("Lisbon");
      fact("typed", "Changed Mind, +1 555 0100, Lisbon");
    });

    await test.step("press Cancel", async () => {
      await page.getByTestId("edit-profile-cancel").click();
      await expect(page, "Cancel goes back to the profile").toHaveURL(
        /\/app\/profile$/,
      );
    });

    await test.step("the profile is as it was, also after a reload", async () => {
      for (const round of ["after Cancel", "after a reload"]) {
        if (round === "after a reload") await page.reload();
        await expect(
          page.getByTestId("profile-name"),
          `the sign-up name, ${round}`,
        ).toHaveText(name);
        await expect(
          page.getByTestId("profile-phone"),
          `no phone, ${round}`,
        ).toHaveText("Not set");
        await expect(
          page.getByTestId("profile-city"),
          `no city, ${round}`,
        ).toHaveText("Not set");
        await expect(
          page.getByTestId("profile-saved"),
          `no "Profile saved." note, ${round}`,
        ).toHaveCount(0);
      }
    });
  });

  // The country list only offers real countries, but the bank checks again:
  // a tester who edits the list in the browser (anyone can, with the
  // browser's own tools) and picks something else is refused, and the page
  // names it under the Country field.
  test("a country the bank refuses is named under its field", async ({
    page,
  }) => {
    expected(
      "a country 'Planet 9' added to the list and picked: 'Pick a country from the list.' under Country; still on Edit profile; the profile's Country 'Not set'",
    );
    const bad = "Planet 9";
    fact("country", bad);

    await test.step("sign up with the form and open Edit profile", async () => {
      await signUpWithForm(page, "Curious Tester");
      await page.getByTestId("profile-edit-link").click();
      await expect(
        page.getByTestId("edit-profile-form"),
        "the Edit profile form is shown",
      ).toBeVisible();
    });

    // The page's own list, with one more entry, the way a tester would add
    // it in the browser's developer tools.
    await test.step("add a country to the list in the browser and pick it", async () => {
      const country = page.getByTestId("edit-profile-country");
      await country.evaluate((select, value) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = value;
        select.appendChild(option);
      }, bad);
      await country.selectOption(bad);
    });

    await test.step("press Save changes", async () => {
      await page.getByTestId("edit-profile-save").click();
    });

    await test.step("read the error under Country", async () => {
      await expect(
        page.getByTestId("edit-profile-country-error"),
        "the bank's rule is named under the Country field",
      ).toHaveText("Pick a country from the list.");
      await expect(page, "the page stays on Edit profile").toHaveURL(
        /\/app\/profile\/edit$/,
      );
    });

    await test.step("the profile still has no country", async () => {
      await page.getByTestId("edit-profile-cancel").click();
      await expect(
        page.getByTestId("profile-country"),
        "nothing was saved",
      ).toHaveText("Not set");
    });
  });
});
