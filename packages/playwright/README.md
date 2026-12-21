<p align="center"><img src="logo.svg" width="128" alt="dombledor"></p>

# @antischematic/dombledor-playwright

The Playwright adapter for `@antischematic/dombledor`: harnesses that speak in
`Locator`s, keeping Playwright's own lazy resolution, auto-waiting and strict
mode.

## Install

```sh
npm install @antischematic/dombledor @antischematic/dombledor-playwright @playwright/test
```

`@antischematic/dombledor` and `@playwright/test` are **peer dependencies** —
you install them; the adapter does not drag them in.

## Use

```ts
import { test } from '@playwright/test';
import { HTMLHarness, PlaywrightEnvironment } from '@antischematic/dombledor';
import { expect } from '@antischematic/dombledor-playwright';

class Button extends HTMLHarness {
  static hostSelector = '[data-slot=button]';
}

test('saves', async ({ page }) => {
  const environment = PlaywrightEnvironment.fromPage(page);
  const save = environment.getHarness(Button.with('Save'));

  await save.click();
  await expect(save).toBeVisible();
});
```

`expect` is Playwright's `expect`, widened so a harness or an environment can
be the subject, plus `toHave(query)` for "this harness contains that one".

## Notes

- The environment roots on the **Page**, not on a locator: Playwright builds a
  locator's selector from its whole chain, so a root prefix would leak into
  every recorded selector.
- Actions are recorded, not executed. A harness method returns an awaitable
  `Action`, so a generator body stays sequential — and a method that must work
  as a bare statement is a generator, drained by `HarnessFor`.
- ESM only, shipped with source maps and declarations.