// Pins for the opt-in native `cy.getByRole` overwrite (decision 23):
// harness-only options work, unexpressible ones delegate to the captured
// native original, and the harness accname semantics become the public
// behaviour for callers who opt in. The oracle stays untouched — it diffs
// against the TRUE native engine and this spec never loads in its bundle.
import {
  capturedNativeGetByRole,
  mapNativeGetByRoleOptions,
  overwriteNativeGetByRole,
} from './environment.ts';

overwriteNativeGetByRole();

describe('overwrite: cy.getByRole with the harness engine', () => {
  it('registers once per bundle and captures nothing until first use', () => {
    overwriteNativeGetByRole();
    expect(capturedNativeGetByRole()).to.equal(null);
  });

  it('maps expressible options and rejects unexpressible ones', () => {
    expect(mapNativeGetByRoleOptions(undefined)).to.deep.equal({});
    expect(mapNativeGetByRoleOptions({ name: 'Save' })).to.deep.equal({ name: 'Save' });
    expect(mapNativeGetByRoleOptions({ hidden: true })).to.deep.equal({ includeHidden: true });
    expect(mapNativeGetByRoleOptions({ name: /^x$/, exact: true })).to.deep.equal({
      name: /^x$/,
      exact: true,
    });
    expect(mapNativeGetByRoleOptions({ native: true })).to.equal(null);
    expect(mapNativeGetByRoleOptions({ name: 42 })).to.equal(null);
    expect(mapNativeGetByRoleOptions({ name: () => true })).to.equal(null);
  });

  it('serves harness-only state options the native engine ignores', () => {
    cy.visit('/conformance.html');
    cy.getByRole('checkbox', { checked: true } as never).then(($el) => {
      expect($el).to.have.length(1);
      expect($el[0]).to.have.attr('data-mark', 'state-checked');
    });
  });

  it('applies harness accname semantics (placeholder as last-resort name)', () => {
    cy.visit('/conformance.html');
    cy.getByRole('textbox', { name: 'Type here' }).then(($el) => {
      expect($el).to.have.length(1);
      expect($el[0]).to.have.attr('data-mark', 'accn-prefill');
    });
  });

  it('delegates an unexpressible function name to the native engine', () => {
    cy.visit('/conformance.html');
    cy.getByRole('textbox', { name: (n) => n === 'Search site' }).then(($el) => {
      expect($el).to.have.length(1);
      expect($el[0]).to.have.attr('data-mark', 'accn-arialabel');
    });
  });

  it('captures the native original on first use', () => {
    cy.visit('/conformance.html');
    cy.getByRole('button', { name: 'Save' }).then(() => {
      expect(capturedNativeGetByRole()).to.be.a('function');
    });
  });
});