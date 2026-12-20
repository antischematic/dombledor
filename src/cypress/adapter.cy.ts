import { HTMLHarness } from '../core/public.ts';
import type { HarnessPredicate } from '../core/public.ts';
import type { CypressLocator, CypressRuntime } from './environment.ts';
import { CypressEnvironment } from './environment.ts';

class ButtonPart extends HTMLHarness {
  static hostSelector = '[data-slot=button]';

  // Flow-only primitives (read/until/root) are reached through harness-defined
  // methods — createFlow is protected on Harness by design.
  state() {
    return this.createFlow()
      .read('mark', (loc) => loc.getAttribute('data-mark'))
      .read('text', (loc) => loc.textContent())
      .read('visible', (loc) => loc.isVisible());
  }

}
class TriggerPart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-trigger]';

  // Eager field, lazy locator: building the harness queues nothing.
  content = this.documentRoot().getHarness(DialogPart);

  open() {
    return this.createFlow().click().return(this.content);
  }
}
class DialogPart extends HTMLHarness {
  static hostSelector = { role: 'dialog' } as const;

  // The overlay portals as a sibling of the content, so it is only reachable
  // from the document root: re-root the flow there mid-pipeline.
  close() {
    const closer = this.documentRoot().getHarness(
      DialogClosePart,
      DialogOverlayPart,
    );
    return this.createFlow().root(closer.host).click();
  }
}
class DialogClosePart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-close]';
}
class DialogOverlayPart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-overlay]';
}

// Usage contract (pinned empirically against the Cypress 16.6 runner):
//
// - Harness action methods return FlowBuilders. Awaiting one compiles its
//   steps into ONE flat Cypress queue, enqueued synchronously at execute()
//   (before the drain); the only mid-drain work is then callbacks returning
//   plain values or chainables — never native Promises. Building a flow
//   never uses async/await: steps are data.
// - The runner is UNRELIABLE when a test body awaits a pipeline and then
//   builds a SECOND pipeline after that await ("test was stopped"). One
//   pipeline per test, awaited once at the boundary: chain dependent steps
//   INSIDE the flow (read/returnWith/root/until) instead of awaiting twice.
//   Raw cy.* commands after the await are still fine. The same limit applies
//   to generator drains: see the `generator drains` suite at the bottom.
// - Element-expecting reads wait-then-fail under the framework timeout;
//   null is reserved for absent attributes; isVisible is the one immediate
//   read.

function useEnv(): CypressEnvironment {
  const runtime: CypressRuntime = {
    root: () => cy.root(),
    wrap: (subject) => cy.wrap(subject),
    // Bridges reject through the fail listener: after a command failure
    // Cypress skips every later command, so the chain's own rejection path
    // never runs and a bridged Promise would hang into an opaque
    // "test was stopped".
    onFail: (listener) => {
      cy.on('fail', listener);
    },
    press: (key) => cy.press(key),
  };
  return CypressEnvironment.fromCy(runtime);
}

describe('cypress adapter (flows)', () => {
  it('reads text, attributes and visibility in one pipeline', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const button = env.getHarness(ButtonPart.with('Save'));
    const state = await button.state().returnWith((ctx) => ctx.reads);
    expect(state).to.deep.equal({
      mark: 'save',
      text: 'Save',
      visible: true,
    });
  });

  it('clicks through the flow pipeline', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    await env.getHarness(ButtonPart.with('Save')).click();
    cy.window()
      .its('clicks')
      .should('deep.equal', ['save']);
  });

  // Page-level convenience, not a harness-scoped action: awaited directly,
  // because the caller owns which element has focus.
  it('press sends the key to whatever the page has focused', async () => {
    cy.visit('/fixture.html', {
      onBeforeLoad(win) {
        win.addEventListener('keydown', (event) => {
          (win as any).pressed = event.key;
        });
      },
    });
    const env = useEnv();
    await env.getHarness(ButtonPart.with('Save')).press('Escape');
    cy.window().its('pressed').should('equal', 'Escape');
  });

  it('open() clicks the trigger and reaches the late dialog in one pipeline', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const trigger = env.getHarness(TriggerPart);
    const content = trigger.content;

    // The pilot's `open()` (click + return the harness) compiles to one
    // pipeline; the post-open assertions chain as reads against the
    // re-rooted content locator instead of a second awaited pipeline.
    const opened = await env
      .createFlow(trigger.host as CypressLocator)
      .click()
      .root(content.host)
      .read('id', (loc) => loc.getAttribute('id'))
      .read('visible', (loc) => loc.isVisible())
      .returnWith((ctx) => ctx.reads);
    expect(opened).to.deep.equal({ id: 't1-dialog', visible: true });
  });

  it('open() resolves to the dialog harness instance', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const dialog = await env.getHarness(TriggerPart).open();
    expect(dialog).to.be.instanceOf(DialogPart);
  });

  it('re-scans per step: content filter built mid-pipeline sees the new DOM', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();

    const dialog = env.getHarness(DialogPart.with(ButtonPart.with('Submit')));
    const trigger = env.getHarness(TriggerPart);
    const id = await env
      .createFlow(trigger.host as CypressLocator)
      .click()
      .root(dialog.host)
      .getAttribute('id');
    expect(id).to.equal('t1-dialog');
  });

  it('close() re-roots mid-pipeline and races overlay-first', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const closer = env
      .documentRootEnvironment()
      .getHarness(DialogClosePart, DialogOverlayPart);

    const trigger = env.getHarness(TriggerPart);
    await env
      .createFlow(trigger.host as CypressLocator)
      .click()
      .root(closer.host)
      .click();
    cy.get('[role=dialog]').should('not.exist');
    cy.window()
      .its('clicks')
      .should('deep.equal', ['t1-overlay']);
  });

  it('read() stores into the flow context consumed by returnWith()', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();

    const trigger = env.getHarness(TriggerPart);
    const controls = await env
      .createFlow(trigger.host as CypressLocator)
      .click()
      .read('controls', (loc) => loc.getAttribute('aria-controls'))
      .returnWith((ctx) => ctx.reads.controls);
    expect(controls).to.equal('t1-dialog');
  });

  it('until() polls late DOM and resolves true', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();

    const trigger = env.getHarness(TriggerPart);
    const late = env.getHarness(ButtonPart.with({ text: 'Late' }));
    const visible = await env
      .createFlow(trigger.host as CypressLocator)
      .click()
      .root(late.host)
      .until((loc) => loc.isVisible());
    expect(visible).to.equal(true);
  });

  it('until() fails when the predicate never holds', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();

    const trigger = env.getHarness(TriggerPart);
    let failure: unknown;
    await env
      .createFlow(trigger.host as CypressLocator)
      .click()
      .until(() => false, { timeout: 300 })
      .then(
        () => {},
        (error) => {
          failure = error;
        },
      );
    expect(String(failure)).to.contain('Timed out waiting');
  });
});

describe('cypress adapter (query semantics)', () => {
  function markOf(query: HarnessPredicate<ButtonPart>) {
    const env = useEnv();
    return env.getHarness(query).host.getAttribute('data-mark');
  }

  it('matches a string case-insensitively', async () => {
    cy.visit('/fixture.html');
    expect(await markOf(ButtonPart.with('save'))).to.equal('save');
  });

  it('normalises surrounding whitespace', async () => {
    cy.visit('/fixture.html');
    expect(await markOf(ButtonPart.with({ text: '  Save  ' }))).to.equal('save');
  });

  it('matches a RegExp', async () => {
    cy.visit('/fixture.html');
    expect(await markOf(ButtonPart.with({ text: /^Save$/ }))).to.equal('save');
  });

  it('honours exact: true — a non-match fails at the framework timeout', async () => {
    cy.visit('/fixture.html');
    let failure: unknown;
    try {
      await markOf(ButtonPart.with({ text: 'save', exact: true }));
    } catch (error) {
      failure = error;
    }
    expect(String(failure)).to.contain('Timed out waiting');
  });

  it('resolves a multi-match to the first element in document order', async () => {
    cy.visit('/fixture.html');
    expect(await markOf(ButtonPart.with('Duplicate'))).to.equal('dup1');
  });

  it('eventually matches and clicks DOM that renders late', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const late = env.getHarness(ButtonPart.with({ text: 'Late' }));

    const mark = await env
      .createFlow(late.host as CypressLocator)
      .click()
      .read('mark', (loc) => loc.getAttribute('data-mark'))
      .returnWith((ctx) => ctx.reads.mark);
    expect(mark).to.equal('late');
    cy.window()
      .its('clicks')
      .should('deep.equal', ['late']);
  });
});

// Generator authoring. A test body may bridge a chainable into a native
// Promise exactly ONCE (pinned against 16.6 with harness-free probes: a
// second bridge — enqueued directly or from inside `cy.then` — fails with
// "Cypress test was stopped while running this command"). So a test awaits
// at most one drainable; everything else composes into it with `yield*`,
// which the pump INLINES rather than bridging again. Plain `cy.*` commands
// and pure awaits between drains are unaffected.
describe('cypress adapter (generator drains)', () => {
  class MarkButtonPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *clickAndMark() {
      yield* this.click();
      return yield* this.getAttribute('data-mark');
    }
  }

  class CallerPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    // A harness arriving as an argument. The parameter is declared with the
    // authoring type and parameter lifting rewrites it to `HarnessFor<T>`, so
    // the drainable a test passes is already the right shape.
    *callWith(target: MarkButtonPart) {
      const mark = yield* target.clickAndMark();
      return `called:${mark}`;
    }
  }

  class OpenerPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    // A harness obtained from getHarness, so its generator method arrives as
    // a Drainable and is inlined into the outer drain.
    trigger = this.documentRoot().getHarness(TriggerPart);

    *open() {
      return yield* this.trigger.open();
    }
  }

  class ThrowingPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    *boom() {
      yield* this.click();
      throw new Error('boom from the pump');
    }
  }

  it('drains a generator method to its resumed value', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const mark = await env.getHarness(MarkButtonPart.with('Save')).clickAndMark();
    expect(mark).to.equal('save');
    cy.window()
      .its('clicks')
      .should('deep.equal', ['save']);
  });

  it('drains a harness passed in as an argument inside the callee', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const out = await env
      .getHarness(CallerPart.with('Delegate'))
      .callWith(env.getHarness(MarkButtonPart.with('Save')));
    expect(out).to.equal('called:save');
    cy.window()
      .its('clicks')
      .should('deep.equal', ['save']);
  });

  it('inlines nested yield* delegation into the single drain', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    const dialog = await env.getHarness(OpenerPart).open();
    expect(dialog).to.be.instanceOf(DialogPart);
    cy.get('[role=dialog]').should('be.visible');
  });

  it('rejects the drain when the generator body throws', async () => {
    cy.visit('/fixture.html');
    const env = useEnv();
    let failure: unknown;
    try {
      await env.getHarness(ThrowingPart.with('Save')).boom();
    } catch (error) {
      failure = error;
    }
    expect(String(failure)).to.contain('boom from the pump');
  });
});