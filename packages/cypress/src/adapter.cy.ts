import { HTMLHarness } from '@antischematic/dombledor';
import type { HarnessPredicate } from '@antischematic/dombledor';
import { getHarness, getLoader } from './environment.ts';
import type { CypressAction, CypressChainable } from './environment.ts';

class ButtonPart extends HTMLHarness {
  static hostSelector = '[data-slot=button]';

  // Multi-read compositions belong on the harness: dependent steps must
  // compose into ONE queue drain, and a native DOM mutation between them
  // races the drain's scan.
  *state() {
    return {
      mark: yield* this.getAttribute('data-mark'),
      text: yield* this.textContent(),
      visible: yield* this.isVisible(),
    };
  }
}
class TriggerPart extends HTMLHarness {
  static hostSelector = '[data-slot=dialog-trigger]';

  // Eager field, lazy locator: building the harness queues nothing.
  content = this.documentRoot().getHarness(DialogPart);
  late = this.documentRoot().getHarness(ButtonPart.with({ text: 'Late' }));
  submitDialog = this.documentRoot().getHarness(
    DialogPart.with(ButtonPart.with('Submit')),
  );

  // Multi-step compositions are harness-authored: a test never builds a
  // pipeline itself, it links these generators to the queue, which drains
  // them into ONE flat chain.
  *open() {
    yield* this.click();
    return this.content;
  }
  *clickAndWaitLate() {
    yield* this.click();
    return yield* this.late.until((host) => host.isVisible());
  }
  *waitForever() {
    return yield* this.until(() => false, { timeout: 300 });
  }

  // The trigger click is a STEP of these drains, never a native command
  // before them: a native click's DOM mutations race the drain's scan, so
  // post-click reads only see the new DOM when the click is in the queue.
  *openAndReadSubmitId() {
    yield* this.click();
    return yield* this.submitDialog.getAttribute('id');
  }
  *openAndClose() {
    yield* this.click();
    yield* this.content.close();
  }
  *openAndReadScopedSubmit() {
    yield* this.click();
    // The harness environment is rooted on the host, so re-root at the
    // document before scoping: the child loader scopes the query to the
    // single dialog host — at document scope ButtonPart would match four
    // buttons, under the host exactly one (Submit).
    const submit = this.environment
      .documentRootLoader()
      .getChildLoader(DialogPart)
      .getHarness(ButtonPart);
    return yield* submit.textContent();
  }
}
class DialogPart extends HTMLHarness {
  static hostSelector = { role: 'dialog' } as const;

  // The overlay portals as a sibling of the content, so it is only reachable
  // from the document root: re-root the query there.
  //
  // A GENERATOR, not a bare action unit: the drainable is built at
  // construction, so the statement enqueues like the native command it stands
  // in for.
  *close() {
    const closer = this.documentRoot().getHarness(
      DialogClosePart,
      DialogOverlayPart,
    );
    yield* closer.click();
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
// - `getHarness(Query)` / `getLoader(Query)` are the entry points and use the
//   global `cy`: no environment to build, nothing to await.
// - Test bodies author with native `cy.*` commands and harness methods only,
//   and NEVER await. A harness value links to the queue with `.then`, and the
//   body asserts inside that callback — `.then` is Cypress's own, so there is
//   no bridge anywhere for a native DOM mutation to race.
// - Raw Cypress commands hang straight off a harness (`should`, `invoke`,
//   `get`, …): they are forwarded to the host's element chainable, strict and
//   lazy.
// - Composing steps is harness work (a generator) because dependent steps
//   must join ONE flat queue.
// - A harness authoring method that must work as a BARE STATEMENT
//   (`dialogContent.close()`) is a GENERATOR: a drainable is built at
//   construction, so it enqueues like the native command it stands in for,
//   where a promise-native wrapper would have linked only on `.then` and left
//   the statement a silent no-op.
// - The absence-tolerant assertions (`not.exist`, `not.exists`,
//   `not.be.empty`, `not.empty`, `not.have.length`, `not.length`) resolve on
//   an absent host WITHOUT any special chain: the scan is a query returning
//   the EMPTY match set, and the forwarded assertion IS the retry gate, so
//   the first invocation's empty jQuery subject satisfies them. A failing
//   assertion — `not.be.visible`, a callback, `not().should('exist')` —
//   burns the full timeout on both paths, exactly as native
//   `cy.get(absent).should(...)` does (session 31: the enumerated-set chain
//   was removed; parity is what the pins below hold).
// - Commands enqueued from a `.then()` callback run, and their assertion
//   failures fail the test, so post-drain native assertions
//   (`cy.get(...).should(...)`, `cy.window().its('clicks')`) belong INSIDE
//   the same callback rather than after it.
// - A negative outcome is asserted from a `cy.on('fail')` handler: a failing
//   command skips every later command, so nothing queued behind it can run,
//   and a registered fail listener keeps the test green. The handler's own
//   assertion decides the outcome — a matching fragment passes, a
//   mismatching one fails the test with the assertion's own message.
// - History (why there is no seam to call). Before this surface, harness
//   methods handed tests promise-native wrappers whose `then()` bridged to a
//   native Promise, and that shape is where the queue-reordering race lived:
//   a native DOM mutation before the await raced the bridge's scan (pinned
//   2026-12-21 — a native click's dialog/late DOM stayed invisible to the
//   scan even across a 1.5s wait and full retry budgets, while the same DOM
//   was visible to native commands), and a SECOND sequential awaited bridge
//   stopped the runner ("Cypress test was stopped"). Removing the bridges
//   removed both hazards; the compositions themselves stay harness-authored.
// - Element-expecting reads wait-then-fail under the framework timeout;
//   null is reserved for absent attributes; isVisible is the one immediate
//   read.

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Anything the queue accepts as a link target: an action unit or a generator
 * drainable.
 */
interface Linked {
  then(
    onFulfilled?: (value: any) => unknown,
    onRejected?: (error: unknown) => unknown,
  ): CypressChainable;
}

/**
 * A negative outcome, queue-native: `cy.on('fail')` is the only place a
 * command failure is observable — every later command is skipped — and the
 * listener's own assertion decides the test's outcome. The trailing `then`
 * catches the opposite regression: the op SUCCEEDING when a failure was
 * expected.
 */
function expectFailure(
  linked: Linked,
  fragment: string,
): CypressChainable {
  let failure: unknown = null;
  cy.on('fail', (error) => {
    failure = error;
    expect(messageOf(error)).to.contain(fragment);
  });
  return linked.then(() => {
    // Reached only when the op succeeded, so `failure` is still null and
    // this assertion is the failure.
    expect(failure, 'expected the drain to fail').to.not.equal(null);
  });
}

describe('cypress adapter (authoring)', () => {
  // The authoring shape with no plumbing at all: two harnesses, raw Cypress
  // commands hung straight off them, and `.then` only where the DOM state has
  // to feed the next assertion.
  it('hangs raw Cypress commands off harnesses and chains with then', () => {
    cy.visit('/fixture.html');
    const dialog = getHarness(DialogPart);
    const trigger = getHarness(TriggerPart);
    trigger.should('have.text', 'Open');
    trigger.click();
    trigger.invoke('attr', 'aria-controls').then((id) => {
      dialog.should('have.attr', 'id', id);
    });
  });

  it('reads text, attributes and visibility in one drain', () => {
    cy.visit('/fixture.html');
    getHarness(ButtonPart.with('Save')).state().then((state) => {
      expect(state).to.deep.equal({
        mark: 'save',
        text: 'Save',
        visible: true,
      });
    });
  });

  it('clicks through the harness', () => {
    cy.visit('/fixture.html');
    getHarness(ButtonPart.with('Save')).click().then(() => {
      cy.window()
        .its('clicks')
        .should('deep.equal', ['save']);
    });
  });

  // Page-level convenience, not a harness-scoped action: the unit is chained
  // directly, because the caller owns which element has focus.
  it('press sends the key to whatever the page has focused', () => {
    cy.visit('/fixture.html', {
      onBeforeLoad(win) {
        win.addEventListener('keydown', (event) => {
          (win as any).pressed = event.key;
        });
      },
    });
    getHarness(ButtonPart.with('Save'))
      .press('Escape')
      .then(() => {
        cy.window().its('pressed').should('equal', 'Escape');
      });
  });

  it('open() clicks the trigger and reaches the late dialog', () => {
    cy.visit('/fixture.html');
    getHarness(TriggerPart).open().then((dialog) => {
      expect(dialog).to.be.instanceOf(DialogPart);
      cy.get('[role=dialog]')
        .should('be.visible')
        .and('have.id', 't1-dialog');
    });
  });

  it('content filter resolves against DOM that renders after the click', () => {
    cy.visit('/fixture.html');
    // The click is a drain step, so the lazily-resolved content filter
    // (built before the dialog exists) scans a DOM that now has the dialog.
    getHarness(TriggerPart)
      .openAndReadSubmitId()
      .then((id) => {
        expect(id).to.equal('t1-dialog');
      });
  });

  it('close() re-roots mid-pipeline and races overlay-first', () => {
    cy.visit('/fixture.html');
    getHarness(TriggerPart).openAndClose().then(() => {
      cy.get('[role=dialog]').should('not.exist');
      cy.window()
        .its('clicks')
        .should('deep.equal', ['t1-overlay']);
    });
  });

  // A bare generator statement is a drainable, and drainables are EAGER: the
  // chain is built at construction, so the statement enqueues like the native
  // command it stands in for. Left lazy it was a silent no-op.
  it('enqueues a bare generator statement inside then', () => {
    cy.visit('/fixture.html');
    getHarness(TriggerPart).open().then((dialog) => {
      expect(dialog).to.be.instanceOf(DialogPart);
      dialog.close();
      cy.get('[role=dialog]').should('not.exist');
      cy.window()
        .its('clicks')
        .should('deep.equal', ['t1-overlay']);
    });
  });

  // `not.exist` resolves the host ABSENCE-TOLERANTLY: one immediate scan, no
  // retry, an empty jQuery collection as the subject. A host chain that throws
  // on absence never produces a subject, so the assertion would time out
  // instead of passing.
  it('asserts not.exist on an absent host without timing out', () => {
    cy.visit('/fixture.html');
    getHarness(DialogPart).should('not.exist');
  });

  // The subject has to be a jQuery COLLECTION, not `null` and not a plain
  // array: chai-jQuery rejects a non-jQuery subject for `be.empty` — the
  // query's own `Cypress.$([])` carries it.
  it('resolves not.be.empty on an absent host', () => {
    cy.visit('/fixture.html');
    getHarness(DialogPart).should('not.be.empty');
  });

  it('resolves not.have.length on an absent host', () => {
    cy.visit('/fixture.html');
    getHarness(DialogPart).should('not.have.length', 1);
  });

  // The control: `not.be.visible` is a real chainer whose gate never passes
  // on an absent host, so it times out. If absence handling ever leaked past
  // the existence names, this would resolve 'ok'.
  it('keeps a non-listed `not` on the strict chain', () => {
    cy.visit('/fixture.html');
    expectFailure(
      getHarness(DialogPart).should('not.be.visible'),
      'Timed out retrying',
    );
  });

  // The two documented shapes below fail like any other failing assertion on
  // an absent host: their gate never passes, so they burn the full timeout.
  // Pinned so a future "absence shortcut" cannot silently make them resolve.
  it('keeps a callback assertion on the strict chain', () => {
    cy.visit('/fixture.html');
    expectFailure(
      getHarness(DialogPart).should(($el) => {
        expect($el).to.exist;
      }),
      'Timed out retrying',
    );
  });

  it('keeps not().should on the strict chain', () => {
    cy.visit('/fixture.html');
    expectFailure(
      getHarness(DialogPart).not().should('exist'),
      'Timed out retrying',
    );
  });

  it('fails not.exist once the host has rendered', () => {
    cy.visit('/fixture.html');
    getHarness(TriggerPart).open().then(() => {
      expectFailure(
        getHarness(DialogPart).should('not.exist'),
        'not to exist in the DOM',
      );
    });
  });

  it('until() polls late DOM and resolves true', () => {
    cy.visit('/fixture.html');
    getHarness(TriggerPart)
      .clickAndWaitLate()
      .then((visible) => {
        expect(visible).to.equal(true);
      });
  });

  it('until() fails when the predicate never holds', () => {
    cy.visit('/fixture.html');
    expectFailure(
      getHarness(TriggerPart).waitForever(),
      'Timed out retrying',
    );
  });

  // The reason `open()` is a GENERATOR: a drainable is built at CONSTRUCTION,
  // so the statement enqueues like the native command it stands in for and the
  // next command sees the post-click DOM.
  it('runs a harness generator as a bare statement', () => {
    cy.visit('/fixture.html');
    getHarness(TriggerPart).open();
    getHarness(DialogPart).should('exist');
  });

  it('getHarnessAtIndex pins the indexed match among real duplicates', () => {
    cy.visit('/fixture.html');
    getLoader()
      .getHarnessAtIndex(1, ButtonPart)
      .getAttribute('data-mark')
      .then((mark) => {
        expect(mark).to.equal('dup1');
      });
  });

  it('getHarnessAtIndex waits for a late-appended match', () => {
    cy.visit('/fixture.html');
    // The fixture appends a fifth button after 500ms; the read retries
    // until index 4 exists.
    getLoader()
      .getHarnessAtIndex(4, ButtonPart)
      .getAttribute('data-mark')
      .then((mark) => {
        expect(mark).to.equal('late');
      });
  });

  it('getChildLoader scopes queries under the resolved host', () => {
    cy.visit('/fixture.html');
    // The drain builds the child loader after the in-queue click: the child
    // only records ops, and the query resolves lazily against the captured
    // host — at document scope ButtonPart would match four buttons, under
    // the dialog host exactly one (Submit).
    getHarness(TriggerPart)
      .openAndReadScopedSubmit()
      .then((text) => {
        expect(text).to.contain('Submit');
      });
  });
});

describe('cypress adapter (query semantics)', () => {
  // The read is the harness's own action unit — queue-land by construction —
  // so the query semantics under test are the ones the harness resolves.
  function markOf(query: HarnessPredicate<ButtonPart>): CypressAction<string | null> {
    return getHarness(query).getAttribute('data-mark');
  }

  it('matches a string case-insensitively', () => {
    cy.visit('/fixture.html');
    markOf(ButtonPart.with('save')).then((mark) => {
      expect(mark).to.equal('save');
    });
  });

  it('normalises surrounding whitespace', () => {
    cy.visit('/fixture.html');
    markOf(ButtonPart.with({ text: '  Save  ' })).then((mark) => {
      expect(mark).to.equal('save');
    });
  });

  it('matches a RegExp', () => {
    cy.visit('/fixture.html');
    markOf(ButtonPart.with({ text: /^Save$/ })).then((mark) => {
      expect(mark).to.equal('save');
    });
  });

  it('honours exact: true — a non-match fails at the framework timeout', () => {
    cy.visit('/fixture.html');
    expectFailure(
      markOf(ButtonPart.with({ text: 'save', exact: true })),
      'Timed out retrying',
    );
  });

  it('resolves a multi-match to the first element in document order', () => {
    cy.visit('/fixture.html');
    markOf(ButtonPart.with('Duplicate')).then((mark) => {
      expect(mark).to.equal('dup1');
    });
  });

  it('eventually matches and clicks DOM that renders late', () => {
    cy.visit('/fixture.html');
    getHarness(ButtonPart.with({ text: 'Late' }))
      .click()
      .then(() => {
        cy.window()
          .its('clicks')
          .should('deep.equal', ['late']);
      });
  });

  // The scan-once divergence, pinned: the OLD adapter captured the matched
  // element once and retried the assertion against that STALE subject, so a
  // node replaced mid-retry could never satisfy the assertion. The query
  // re-runs the scan on every retry (session 28 round 6), so the assertion
  // gate sees the replacement.
  it('re-queries a host replaced mid-retry', () => {
    cy.visit('/fixture.html');
    cy.window().then((win) => {
      // An AUT-realm timer fires mid-retry: the first scan matches the
      // ORIGINAL node, whose data-mark never satisfies the assertion.
      setTimeout(() => {
        const old = win.document.querySelector('[data-mark=save]')!;
        const next = old.cloneNode(true) as HTMLElement;
        next.dataset.mark = 'replaced';
        old.replaceWith(next);
      }, 500);
    });
    getHarness(ButtonPart.with('Save')).should('have.attr', 'data-mark', 'replaced');
  });

  // The per-assertion timeout rides the query itself now (the old
  // root(options) propagation workaround is gone), so it bounds the WHOLE
  // retryable unit — native parity, where the old chain let the forwarded
  // assertion run on under defaultCommandTimeout.
  it('bounds the forwarded assertion with the query timeout', () => {
    cy.visit('/fixture.html');
    expectFailure(
      getHarness(DialogPart).should('exist', { timeout: 500 }),
      'after 500ms',
    );
  });
});

// Generator authoring. A drainable is linked onto ONE chain: a nested
// drainable is LINKED through its already-built chain, never re-stepped, so
// `yield*` composition joins the same queue and opens no second bridge.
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
    // authoring type and parameter lifting rewrites it to the Cypress view, so
    // the drainable a test passes is already the right shape.
    *callWith(target: MarkButtonPart) {
      const mark = yield* target.clickAndMark();
      return `called:${mark}`;
    }
  }

  class OpenerPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    // A harness obtained from getHarness, so its generator method arrives as a
    // drainable and is inlined into the outer drain.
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

  class LedgerPart extends HTMLHarness {
    static hostSelector = '[data-slot=button]';

    // FIVE sequential yields — action, read, read, action, read — with each
    // resumed value carried to the next step. The drain must survive as many
    // re-entries as the body has, linking one chainable per yield.
    *actAndRead() {
      yield* this.click();
      const mark = yield* this.getAttribute('data-mark');
      const text = yield* this.textContent();
      yield* this.hover();
      const visible = yield* this.isVisible();
      return { mark, text, visible };
    }
  }

  it('drains a generator method to its resumed value', () => {
    cy.visit('/fixture.html');
    getHarness(MarkButtonPart.with('Save'))
      .clickAndMark()
      .then((mark) => {
        expect(mark).to.equal('save');
        cy.window()
          .its('clicks')
          .should('deep.equal', ['save']);
      });
  });

  it('drains a harness passed in as an argument inside the callee', () => {
    cy.visit('/fixture.html');
    getHarness(CallerPart.with('Delegate'))
      .callWith(getHarness(MarkButtonPart.with('Save')))
      .then((out) => {
        expect(out).to.equal('called:save');
        cy.window()
          .its('clicks')
          .should('deep.equal', ['save']);
      });
  });

  it('inlines nested yield* delegation into the single drain', () => {
    cy.visit('/fixture.html');
    getHarness(OpenerPart).open().then((dialog) => {
      expect(dialog).to.be.instanceOf(DialogPart);
      cy.get('[role=dialog]').should('be.visible');
    });
  });

  // Clause (c) of the createFlow removal: with no flow to record, the
  // generator pump is the ONLY carrier of a multi-step composition, so a body
  // that yields reads and actions interleaved must drain in order inside one
  // queue — and every resumed value has to arrive.
  it('drains multiple yield* statements mixing reads and actions', () => {
    cy.visit('/fixture.html');
    getHarness(LedgerPart.with('Save'))
      .actAndRead()
      .then((seen) => {
        expect(seen).to.deep.equal({
          mark: 'save',
          text: 'Save',
          visible: true,
        });
        cy.window()
          .its('clicks')
          .should('deep.equal', ['save']);
      });
  });

  it('rejects the drain when the generator body throws', () => {
    cy.visit('/fixture.html');
    expectFailure(
      getHarness(ThrowingPart.with('Save')).boom(),
      'boom from the pump',
    );
  });
});