// Playwright's page type, for the helper that reads the list's rows.
import type { Page } from "@playwright/test";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../framework/fixtures/resultBlock";
// The runner helpers: the catalog and its counts, one flow, the groups, the Run tab.
import {
  catalog,
  countByKind,
  flowById,
  groups,
  openRunTab,
} from "../../framework/helpers/runner";

// Picking what to run: three levels, plain names, a sentence per flow, how it
// went last time, and a search that says where else to look.

test.describe("The picker", () => {
  // The picker's three levels show the same counts as the committed catalog.
  test("offers three levels with the catalog's own counts", async ({
    page,
  }) => {
    expected(
      "the group, spec and suite counts equal the catalog's; 'N suites'; the group level pressed",
    );
    await openRunTab(page);

    // Each level's count, from the catalog.
    await expect(page.getByTestId("picker-count-group")).toHaveText(
      String(countByKind("group")),
    );
    await expect(page.getByTestId("picker-count-spec")).toHaveText(
      String(countByKind("spec")),
    );
    await expect(page.getByTestId("picker-count-suite")).toHaveText(
      String(countByKind("suite")),
    );
    await expect(page.getByTestId("flow-count")).toHaveText(
      `${countByKind("group")} suites`,
    );
    // Groups are shown first.
    await expect(page.getByTestId("picker-level-group")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  // Every group card shows its plain name, its sentence and a time; two show
  // how they went last time.
  test("names every suite in plain words, with what it checks", async ({
    page,
  }) => {
    expected(
      "each group card shows its label, description and a time in minutes; functional shows its test count and Passed; API shows Cancelled",
    );
    await openRunTab(page);

    // Each group's card.
    for (const group of groups()) {
      const card = page.locator(
        `[data-testid="flow-row"][data-flow-id="${group.id}"]`,
      );
      await expect(card.getByTestId("flow-name")).toHaveText(group.label);
      await expect(card.getByTestId("flow-summary")).toHaveText(
        group.description,
      );
      await expect(card.getByTestId("flow-time")).toContainText("minute");
    }

    // The seeded history: a suite nothing in this suite touches.
    const functional = page.locator(
      '[data-testid="flow-row"][data-flow-id="group-functional"]',
    );
    await expect(functional.getByTestId("flow-tests")).toHaveText(
      `${flowById("group-functional").testCount} tests`,
    );
    await expect(functional.getByTestId("flow-last")).toContainText("Passed");

    // And one whose last run was cancelled.
    const api = page.locator(
      '[data-testid="flow-row"][data-flow-id="group-api"]',
    );
    await expect(api.getByTestId("flow-last")).toContainText("Cancelled");
  });

  // The Python suites (2026-12-01): in the Functional section, each right
  // after its TypeScript twin, marked with the Python icon, with its count.
  test("shows the Python suites under Functional, after API and End-to-End, with the Python icon", async ({
    page,
  }) => {
    expected(
      "the Functional section lists API then Python API, and End-to-End then Python End-to-End; each Python row has the Python icon and the catalog's test count",
    );
    await openRunTab(page);
    // The Functional section of the suites list (the quick-runs strip above
    // it has its own copy).
    const functional = page
      .getByTestId("flow-list")
      .locator('[data-testid="suite-section"][data-category="functional"]');

    // The order of the suites in the section.
    const ids = await functional
      .getByTestId("flow-row")
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("data-flow-id")),
      );
    fact("functional suites", ids);
    await test.step("each Python suite sits right after its twin", () => {
      expect(
        ids.indexOf("group-python-api"),
        "Python API comes right after API",
      ).toBe(ids.indexOf("group-api") + 1);
      expect(
        ids.indexOf("group-python-e2e"),
        "Python End-to-End comes right after End-to-End",
      ).toBe(ids.indexOf("group-e2e") + 1);
    });

    // Each Python row: the icon and the count.
    for (const id of ["group-python-api", "group-python-e2e"]) {
      await test.step(`${id} shows the Python icon and its count`, async () => {
        const row = functional.locator(
          `[data-testid="flow-row"][data-flow-id="${id}"]`,
        );
        await expect(
          row.locator('use[href="#icon-python"]'),
          `${id} is marked with the Python icon`,
        ).toHaveCount(1);
        await expect(
          row.getByTestId("flow-tests"),
          `${id} shows the catalog's count`,
        ).toHaveText(`${flowById(id).testCount} tests`);
      });
    }
  });

  // The page level groups specs by area, each with the sentence from its spec.
  test("groups the pages by area, each with a sentence from its spec", async ({
    page,
  }) => {
    expected(
      "'N pages'; the first section is Bank screens; the Cards card shows its catalog summary",
    );
    await openRunTab(page);
    await page.getByTestId("picker-level-spec").click();

    // The count and the first area.
    await expect(page.getByTestId("flow-count")).toHaveText(
      `${countByKind("spec")} pages`,
    );
    const sections = page.getByTestId("flow-section");
    await expect(sections.first()).toHaveAttribute("data-area", "bank-screens");
    await expect(sections.first()).toContainText("Bank screens");

    // The Cards page's card.
    const cards = page.locator(
      '[data-testid="flow-row"][data-flow-id="spec-app-react-bank-cards"]',
    );
    await expect(cards.getByTestId("flow-name")).toHaveText("Cards");
    await expect(cards.getByTestId("flow-summary")).toHaveText(
      flowById("spec-app-react-bank-cards").summary as string,
    );
  });

  // The check level names a describe block by its title and says which page it is in.
  test("names a single check by its block, and the page it lives in", async ({
    page,
  }) => {
    expected(
      "the cards spec's describe block is listed by its title, 'In Cards'",
    );
    // The cards spec's describe block, from the catalog.
    const block = catalog().flows.find(
      (flow) =>
        flow.kind === "suite" &&
        flow.path === "tests/e2e/app/react-bank-cards.spec.ts",
    );
    if (!block) throw new Error("the cards spec has no describe block");
    fact("block", block.id);

    await openRunTab(page);
    await page.getByTestId("picker-level-suite").click();

    const row = page.locator(
      `[data-testid="flow-row"][data-flow-id="${block.id}"]`,
    );
    await expect(row.getByTestId("flow-name")).toHaveText(
      block.title as string,
    );
    await expect(row.getByTestId("flow-summary")).toContainText("In Cards");
  });

  // Searching narrows the level and, when a level has nothing, says which
  // other level does; Escape clears it.
  test("search narrows a level and points at the others", async ({ page }) => {
    expected(
      "'cards': 0 groups and a pointer to pages; the pages level lists only card rows; Escape restores 'N pages'",
    );
    await openRunTab(page);
    await page.getByTestId("flow-filter").fill("cards");

    // No suite is about cards, so the level says where to look instead.
    await expect(page.getByTestId("picker-count-group")).toHaveText("0");
    await expect(page.getByTestId("flow-list-empty")).toContainText("pages");

    // How many pages matched.
    const pages = Number(
      await page.getByTestId("picker-count-spec").textContent(),
    );
    fact("pages", pages);
    expect(pages).toBeGreaterThan(0);

    // On the pages level, every row is about cards.
    await page.getByTestId("picker-level-spec").click();
    await expect(page.getByTestId("flow-row")).toHaveCount(pages);
    for (const row of await page.getByTestId("flow-row").all()) {
      const text = ((await row.textContent()) || "").toLowerCase();
      const id = (await row.getAttribute("data-flow-id")) || "";
      expect(`${text} ${id}`).toContain("card");
    }

    // Escape clears the search.
    await page.getByTestId("flow-filter").press("Escape");
    await expect(page.getByTestId("flow-count")).toHaveText(
      `${countByKind("spec")} pages`,
    );
  });

  // The options start folded with a one-line summary; changing the browser
  // updates it, and Reset puts it back.
  test("keeps the options folded and sums them up in one line", async ({
    page,
  }) => {
    expected(
      "folded, summary 'Chromium' and 'Pipeline build'; environment pipeline with a hint; Firefox shows in the summary; Reset back to Chromium",
    );
    await openRunTab(page);

    // Folded, with a summary.
    const card = page.getByTestId("options-card");
    await expect(card).not.toHaveAttribute("open", "");
    await expect(page.getByTestId("options-summary")).toContainText("Chromium");
    await expect(page.getByTestId("options-summary")).toContainText(
      "Pipeline build",
    );

    // Unfolded: the environment and its hint.
    await card.locator("summary").click();
    await expect(page.getByTestId("option-environment")).toHaveValue(
      "pipeline",
    );
    await expect(page.getByTestId("option-environment-hint")).not.toBeEmpty();

    // Firefox, then Reset.
    await page.getByTestId("option-browser").selectOption("firefox");
    await expect(page.getByTestId("options-summary")).toContainText("Firefox");

    await page.getByTestId("options-reset").click();
    await expect(page.getByTestId("options-summary")).toContainText("Chromium");
  });
});

// The two dropdowns (2026-12-03, Asaf: "i need filter so i can choose 'back
// office' or 'e2e'", then "another filed that related to the first one sub
// field like 'bank screen' 'bank api'"). The first picks a type or a part of
// the bank, the second one heading of the list, and it offers only the
// headings left after the first. Every count is checked against the catalog
// or the list itself, never a number typed in here.
test.describe("The picker's two dropdowns", () => {
  // The ids of the rows the list shows, sorted.
  async function rowIds(page: Page): Promise<string[]> {
    const ids = await page
      .getByTestId("flow-list")
      .getByTestId("flow-row")
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("data-flow-id") || ""),
      );
    return ids.sort();
  }

  // UI-only comes from the tests' own @ui-only tag, which discovery copies
  // into the catalog: picking it lists exactly those pages.
  test("on Pages, UI-only lists exactly the pages whose tests are all tagged @ui-only", async ({
    page,
  }) => {
    expected(
      "the first dropdown offers 'UI-only (N)' with N the catalog's ui-only pages; picking it lists exactly them; the counter says 'N of <all> pages'",
    );
    // The pages the catalog tags ui-only.
    const uiOnly = catalog()
      .flows.filter(
        (flow) => flow.kind === "spec" && (flow.tags || []).includes("ui-only"),
      )
      .map((flow) => flow.id)
      .sort();
    fact("ui-only pages in the catalog", uiOnly.length);
    expect(uiOnly.length, "the catalog has UI-only pages").toBeGreaterThan(0);

    await openRunTab(page);
    await page.getByTestId("picker-level-spec").click();

    await test.step("the choice shows the catalog's count", async () => {
      await expect(
        page.getByTestId("flow-pick").locator('option[value="type:ui-only"]'),
        "UI-only is offered with its count",
      ).toHaveText(`UI-only (${uiOnly.length})`);
    });

    await test.step("picking it lists exactly those pages", async () => {
      await page.getByTestId("flow-pick").selectOption("type:ui-only");
      await expect(
        page.getByTestId("flow-count"),
        "the counter says how many of all the pages",
      ).toHaveText(`${uiOnly.length} of ${countByKind("spec")} pages`);
      expect(await rowIds(page), "the rows are the UI-only pages").toEqual(
        uiOnly,
      );
    });
  });

  // The second dropdown follows the first: after Back office, it offers the
  // headings that hold back-office pages, each with its count, and picking
  // one leaves only that heading.
  test("the second dropdown offers only the headings left after the first, and narrows to one", async ({
    page,
  }) => {
    expected(
      "after Back office, the second dropdown lists exactly the headings the list shows, with their counts; Bank screens leaves only that heading's rows",
    );
    await openRunTab(page);
    await page.getByTestId("picker-level-spec").click();
    await page.getByTestId("flow-pick").selectOption("topic:backoffice");

    // The headings the list shows, with how many rows each has.
    const shown = await page
      .getByTestId("flow-list")
      .getByTestId("flow-section")
      .evaluateAll((sections) =>
        sections.map(
          (section) =>
            `${section.getAttribute("data-area")} ${section.querySelectorAll('[data-testid="flow-row"]').length}`,
        ),
      );
    fact("headings after Back office", shown);
    expect(shown.length, "Back office has pages").toBeGreaterThan(0);

    await test.step("the second dropdown offers exactly those headings", async () => {
      const offered = await page
        .getByTestId("flow-pick-section")
        .locator("option")
        .evaluateAll((options) =>
          options
            .filter((option) => (option as HTMLOptionElement).value)
            .map(
              (option) =>
                `${(option as HTMLOptionElement).value} ${(option.textContent || "").replace(/.*\((\d+)\)$/, "$1")}`,
            ),
        );
      expect(offered, "one choice per heading, with its count").toEqual(shown);
    });

    await test.step("Bank screens leaves only that heading", async () => {
      const bankScreens = shown.find((entry) =>
        entry.startsWith("bank-screens "),
      );
      expect(bankScreens, "Back office has Bank screens pages").toBeTruthy();
      const count = Number((bankScreens as string).split(" ")[1]);

      await page.getByTestId("flow-pick-section").selectOption("bank-screens");
      await expect(
        page.getByTestId("flow-list").getByTestId("flow-section"),
        "one heading is left",
      ).toHaveCount(1);
      await expect(
        page.getByTestId("flow-list").getByTestId("flow-section"),
        "and it is Bank screens",
      ).toHaveAttribute("data-area", "bank-screens");
      await expect(
        page.getByTestId("flow-count"),
        "the counter says how many of all the pages",
      ).toHaveText(`${count} of ${countByKind("spec")} pages`);
    });
  });

  // Suites have no parts of the bank (a suite runs them all): the first
  // dropdown offers types only, and Python lists the Python suites.
  test("on Suites, the first dropdown offers types only, and Python lists the Python suites", async ({
    page,
  }) => {
    expected(
      "no 'Part of the bank' group on Suites; Python lists exactly the catalog's pytest suites; the second dropdown offers the suites' own headings",
    );
    const python = catalog()
      .flows.filter((flow) => flow.kind === "group" && flow.runner === "pytest")
      .map((flow) => flow.id)
      .sort();
    fact("python suites", python);

    await openRunTab(page);

    await test.step("types only, no parts of the bank", async () => {
      await expect(
        page.getByTestId("flow-pick").locator('optgroup[label="Type"]'),
        "the Type group is there",
      ).toHaveCount(1);
      await expect(
        page
          .getByTestId("flow-pick")
          .locator('optgroup[label="Part of the bank"]'),
        "no Part of the bank group on Suites",
      ).toHaveCount(0);
      await expect(
        page
          .getByTestId("flow-pick-section")
          .locator('option[value="functional"]'),
        "the second dropdown has the suites' own headings",
      ).toHaveCount(1);
    });

    await test.step("Python lists the Python suites", async () => {
      await page.getByTestId("flow-pick").selectOption("type:python");
      expect(await rowIds(page), "the rows are the pytest suites").toEqual(
        python,
      );
      await expect(
        page.getByTestId("flow-count"),
        "the counter says how many of all the suites",
      ).toHaveText(`${python.length} of ${countByKind("group")} suites`);
    });
  });

  // A choice stays between Pages and Single checks, which share their
  // headings, and goes back to All on Suites, where it does not exist.
  test("a part of the bank stays from Pages to Single checks and goes back to All on Suites", async ({
    page,
  }) => {
    expected(
      "Cards stays chosen on Single checks with 'N of <all> checks'; on Suites both dropdowns are back to All and the counter says '<all> suites'",
    );
    await openRunTab(page);
    await page.getByTestId("picker-level-spec").click();
    await page.getByTestId("flow-pick").selectOption("topic:cards");

    await test.step("Single checks keep Cards", async () => {
      await page.getByTestId("picker-level-suite").click();
      await expect(
        page.getByTestId("flow-pick"),
        "Cards is still chosen",
      ).toHaveValue("topic:cards");
      const shown = await page
        .getByTestId("flow-list")
        .getByTestId("flow-row")
        .count();
      fact("card checks", shown);
      expect(shown, "there are card checks").toBeGreaterThan(0);
      await expect(
        page.getByTestId("flow-count"),
        "the counter says how many of all the checks",
      ).toHaveText(`${shown} of ${countByKind("suite")} checks`);
    });

    await test.step("Suites go back to All", async () => {
      await page.getByTestId("picker-level-group").click();
      await expect(
        page.getByTestId("flow-pick"),
        "the first dropdown is back to All",
      ).toHaveValue("");
      await expect(
        page.getByTestId("flow-pick-section"),
        "the second dropdown is back to All",
      ).toHaveValue("");
      await expect(
        page.getByTestId("flow-count"),
        "every suite shows",
      ).toHaveText(`${countByKind("group")} suites`);
    });
  });

  // A search on top of a choice can leave nothing: the list says so, the
  // choice stays (showing 0), and Clear filters brings the whole level back.
  test("a search that leaves nothing says so, and Clear filters brings every page back", async ({
    page,
  }) => {
    expected(
      "Infra plus 'cards': 'No pages match “cards” with the filters chosen.', Infra shows (0); Clear filters: '<all> pages', both dropdowns and the search empty",
    );
    await openRunTab(page);
    await page.getByTestId("picker-level-spec").click();
    await page.getByTestId("flow-pick").selectOption("type:infra");
    await page.getByTestId("flow-filter").fill("cards");

    await test.step("the list says nothing is left", async () => {
      await expect(
        page.getByTestId("flow-list-empty"),
        "the empty line names the search and the filters",
      ).toContainText("No pages match “cards” with the filters chosen.");
      await expect(
        page.getByTestId("flow-pick").locator('option[value="type:infra"]'),
        "the choice stays, showing 0",
      ).toHaveText("Infra (0)");
    });

    await test.step("Clear filters brings every page back", async () => {
      await page.getByTestId("flow-filters-clear").click();
      await expect(
        page.getByTestId("flow-count"),
        "every page shows",
      ).toHaveText(`${countByKind("spec")} pages`);
      await expect(
        page.getByTestId("flow-pick"),
        "the first dropdown is back to All",
      ).toHaveValue("");
      await expect(
        page.getByTestId("flow-pick-section"),
        "the second dropdown is back to All",
      ).toHaveValue("");
      await expect(
        page.getByTestId("flow-filter"),
        "the search is empty",
      ).toHaveValue("");
    });
  });
});
