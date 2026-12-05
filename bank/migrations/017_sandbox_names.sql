-- Sandbox Bank: the bank's new name (2026-12-05). The repository became
-- Agents-Sandbox, and the bank is now Sandbox Bank. The code writes the new
-- names; this file brings along the rows a running database already holds, so
-- the live site (Neon) matches a fresh one. On a fresh database it runs before
-- the seed, finds nothing to change, and the seed writes the new names itself.
-- The old names below are on purpose: they are what this file looks for.

-- The four demo accounts' emails move to @sandboxbank.test, so the seed finds
-- them on the next start instead of making four new ones and leaving Maya's
-- money and history behind. Only these four: a visitor's own account is never
-- touched, and an address already taken under the new name is left alone.
UPDATE bank_users AS u
   SET email = replace(u.email, '@playgroundbank.test', '@sandboxbank.test')
 WHERE u.email IN (
         'maya@playgroundbank.test',
         'sam@playgroundbank.test',
         'alex@playgroundbank.test',
         'lee@playgroundbank.test'
       )
   AND NOT EXISTS (
         SELECT 1
           FROM bank_users AS taken
          WHERE taken.email = replace(u.email, '@playgroundbank.test', '@sandboxbank.test')
       );

-- Saved messages that name the bank: Maya's welcome, and "An Admin changed
-- what you can do in ...".
UPDATE bank_notifications
   SET title = replace(title, 'Playground Bank', 'Sandbox Bank'),
       body = replace(body, 'Playground Bank', 'Sandbox Bank')
 WHERE title LIKE '%Playground Bank%'
    OR body LIKE '%Playground Bank%';

-- The gear shop's name on statement lines already paid.
UPDATE bank_transactions
   SET counterparty = 'Sandbox Bank gear shop'
 WHERE counterparty = 'Playground Bank gear shop';

-- The house coin keeps its symbol, PLAY, and takes the new name.
UPDATE bank_coins
   SET name = 'Sandbox'
 WHERE symbol = 'PLAY'
   AND name = 'Playground';

-- Left as they were: the audit log, which the database keeps append-only
-- (015_bank_rules.sql), so its old lines keep the emails they were written
-- with; and bank_login_holds, short-lived counts of failed log-ins that
-- expire by themselves.
