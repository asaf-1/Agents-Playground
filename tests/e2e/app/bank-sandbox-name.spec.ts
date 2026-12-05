// Node's file, path and id tools.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// A bank from before a migration, a fresh one, and the database type.
import {
  bankBefore,
  freshBank,
  type BankDb,
} from "../../../framework/helpers/bankDb";
// The shared test password.
import { PASSWORD } from "../../../framework/helpers/bank";
// The bank's own modules, as bank/index.js runs them on start.
import { runMigrations } from "../../../bank/migrate.js";
import { createUser } from "../../../bank/accounts.js";
import { notify } from "../../../bank/notify.js";
import {
  listAccounts,
  openStarterAccounts,
  seedDemoMoney,
} from "../../../bank/money.js";
import {
  DEMO_ACCOUNTS,
  seedDemoAccounts,
  seedDemoBillsAndLoans,
} from "../../../bank/seed.js";

// Sandbox Bank's name everywhere: on the pages, in the demo emails
// (@sandboxbank.test) and on the house coin PLAY, named Sandbox. The bank
// took the name on 2026-12-05. bank/migrations/017_sandbox_names.sql
// brings an existing database (the live site's, on Neon) along; these tests
// prove it on an in-memory copy, prove a fresh bank starts with the new
// names, and keep the old name off every page. They drive the bank's own
// modules, so no server is started.

// The four demo accounts' first names, the part before the @.
const DEMO_NAMES = ["maya", "sam", "alex", "lee"];

// The database is closed when the test is done with it.
let db: BankDb | null = null;
test.afterEach(async () => {
  await db?.close?.();
  db = null;
});

// One row's column, or a count, read fresh.
async function one(sql: string, params: unknown[] = []) {
  const { rows } = await db!.query(sql, params);
  return rows[0] ?? {};
}

test("a bank from before the rename takes the new names, and the seed adds no second set of demo accounts", async () => {
  expected(
    "the four demo emails end @sandboxbank.test with the same ids; a visitor's account is untouched; the welcome, the role message, the shop line and the PLAY coin say Sandbox; seeding again adds no account",
  );

  // A bank with every migration before 017, as the live site had.
  await test.step("open a bank as it stood before the rename", async () => {
    db = await bankBefore(17);
  });

  // What the live site held: the demo accounts on the old emails, a visitor
  // who signed up on that domain, Maya's messages and a paid shop order.
  const ids = await test.step("add the rows an older bank held", async () => {
    const demo: Record<string, string> = {};
    for (const name of DEMO_NAMES) {
      const user = await createUser(db!, {
        email: `${name}@playgroundbank.test`,
        fullName: name,
        password: PASSWORD,
        isDemo: true,
      });
      demo[name] = user.id;
    }
    const visitor = await createUser(db!, {
      email: "visitor@playgroundbank.test",
      fullName: "A visitor",
      password: PASSWORD,
    });
    await notify(db!, {
      userId: demo.maya,
      kind: "welcome",
      title: "Welcome to Playground Bank",
    });
    await notify(db!, {
      userId: demo.maya,
      kind: "account_changed",
      title: "Your access changed",
      body: "An Admin changed what you can do in Playground Bank.",
    });
    await openStarterAccounts(db!, demo.maya);
    const [account] = await listAccounts(db!, demo.maya);
    await db!.query(
      `INSERT INTO bank_transactions
         (id, account_id, kind, amount_cents, balance_after_cents, description, counterparty)
       VALUES ($1, $2, 'shop_purchase', -2500, 0, 'Gear shop order', 'Playground Bank gear shop')`,
      [crypto.randomUUID(), account.id],
    );
    return { demo, visitor: visitor.id as string };
  });

  // The deploy: only the files after 016 run.
  const result =
    await test.step("run the migrations the way a deploy does", async () =>
      runMigrations(db!));
  fact("migrations run", result.ran);
  expect(result.ran, "only 017 is new to this bank").toBe(1);

  await test.step("the demo accounts keep their ids under the new emails", async () => {
    for (const name of DEMO_NAMES) {
      const row = await one("SELECT email FROM bank_users WHERE id = $1", [
        ids.demo[name],
      ]);
      expect(row.email, `${name}'s email`).toBe(`${name}@sandboxbank.test`);
    }
    const visitor = await one("SELECT email FROM bank_users WHERE id = $1", [
      ids.visitor,
    ]);
    expect(visitor.email, "a visitor's own account is never touched").toBe(
      "visitor@playgroundbank.test",
    );
    fact("visitor", visitor.email);
  });

  await test.step("saved text and the coin say Sandbox", async () => {
    const welcome = await one(
      "SELECT title FROM bank_notifications WHERE user_id = $1 AND kind = 'welcome'",
      [ids.demo.maya],
    );
    expect(welcome.title, "Maya's welcome").toBe("Welcome to Sandbox Bank");
    const changed = await one(
      "SELECT body FROM bank_notifications WHERE user_id = $1 AND kind = 'account_changed'",
      [ids.demo.maya],
    );
    expect(changed.body, "the role message").toBe(
      "An Admin changed what you can do in Sandbox Bank.",
    );
    const shop = await one(
      "SELECT counterparty FROM bank_transactions WHERE kind = 'shop_purchase'",
    );
    expect(shop.counterparty, "the shop's statement line").toBe(
      "Sandbox Bank gear shop",
    );
    const coin = await one("SELECT name FROM bank_coins WHERE symbol = 'PLAY'");
    expect(coin.name, "the house coin").toBe("Sandbox");
    fact("coin", `PLAY ${coin.name}`);
  });

  // The live site's next start: the seed must find the four, not add four.
  await test.step("seeding again adds no account", async () => {
    const before = Number(
      (await one("SELECT count(*) AS n FROM bank_users")).n,
    );
    await seedDemoAccounts(db!);
    const after = Number((await one("SELECT count(*) AS n FROM bank_users")).n);
    fact("accounts", `${before} before the seed, ${after} after`);
    expect(after, "no second set of demo accounts").toBe(before);
  });
});

test("a fresh bank starts as Sandbox Bank", async () => {
  expected(
    "after the start-up seed: the demo emails end @sandboxbank.test, Maya's welcome says Sandbox Bank, PLAY is named Sandbox, and no row names Playground",
  );

  // Every migration, then the same seed bank/index.js runs on start.
  await test.step("start a fresh bank and seed it", async () => {
    db = await freshBank();
    await seedDemoAccounts(db);
    await seedDemoMoney(db);
    await seedDemoBillsAndLoans(db);
  });

  await test.step("the demo accounts use the new emails", async () => {
    const emails = DEMO_ACCOUNTS.map(
      (account: { email: string }) => account.email,
    );
    fact("demo emails", emails);
    for (const email of emails) {
      expect(email, "the seed's own list").toMatch(/@sandboxbank\.test$/);
      const row = await one(
        "SELECT count(*) AS n FROM bank_users WHERE email = $1",
        [email],
      );
      expect(Number(row.n), `${email} exists`).toBe(1);
    }
  });

  await test.step("nothing the bank wrote names Playground", async () => {
    const welcome = await one(
      "SELECT title FROM bank_notifications WHERE kind = 'welcome'",
    );
    expect(welcome.title, "Maya's welcome").toBe("Welcome to Sandbox Bank");
    const coin = await one("SELECT name FROM bank_coins WHERE symbol = 'PLAY'");
    expect(coin.name, "the house coin").toBe("Sandbox");
    const left = await one(
      `SELECT
         (SELECT count(*) FROM bank_users WHERE email LIKE '%playground%')
       + (SELECT count(*) FROM bank_notifications WHERE title LIKE '%Playground%' OR body LIKE '%Playground%')
       + (SELECT count(*) FROM bank_transactions WHERE counterparty LIKE '%Playground%' OR description LIKE '%Playground%')
       + (SELECT count(*) FROM bank_coins WHERE name LIKE '%Playground%') AS n`,
    );
    expect(Number(left.n), "rows that still say Playground").toBe(0);
  });
});

// The repository root, three folders up from this file.
const ROOT = path.resolve(__dirname, "..", "..", "..");

// Every file under a folder, at any depth, as a path from the repository root.
function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      return entry.isDirectory() ? filesUnder(rel) : [rel];
    });
}

test("the website and the test runner never say Playground", async () => {
  expected(
    "no 'Playground', 'playgroundbank' or 'playground-bank' in the bank's pages, its server and API, its tracing scripts, or the test runner's pages",
  );
  // What a visitor's browser, the API docs or Jaeger can show: the tracing
  // service name was `playground-bank` until 2026-12-05 and showed on every
  // trace. The old migration files are history and are not read; lower-case
  // `agents-playground` (the Render addresses and the cluster's names) does
  // not match. Text files only: the runner's folder also holds its fonts.
  const files = [
    "web/index.html",
    "server.js",
    "test-runner/server.js",
    ...filesUnder("web/src"),
    ...filesUnder("test-runner/public"),
    ...filesUnder("scripts/tracing"),
    ...fs.readdirSync(path.join(ROOT, "bank")).map((name) => `bank/${name}`),
  ].filter((rel) => /\.(html|css|js|ts|tsx|json|yaml)$/.test(rel));
  fact("files read", files.length);

  const found = files.flatMap((rel) =>
    fs
      .readFileSync(path.join(ROOT, rel), "utf8")
      .split("\n")
      .flatMap((line, index) =>
        /Playground|playgroundbank|playground-bank/.test(line)
          ? [`${rel}:${index + 1}: ${line.trim()}`]
          : [],
      ),
  );
  expect(found, "lines that still say the old name").toEqual([]);
});
