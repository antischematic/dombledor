// Shared conformance fixture: one HTML string served by BOTH runners
// (Cypress via the config server at /conformance.html, Playwright via
// page.setContent). Every trap is a button recording its data-mark into
// window.clicks, so "did the click land" is observable identically.

export const CONFORMANCE_FIXTURE = `<!doctype html>
<html>
  <head>
    <style>
      #covered-wrap { position: relative; display: inline-block; }
      #covered-wrap .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.05); }
      #moving { animation: slide 0.3s linear infinite; }
      @keyframes slide {
        from { transform: translateX(0); }
        to { transform: translateX(60px); }
      }
    </style>
  </head>
  <body>
    <button data-slot="button" data-mark="ok">OK</button>
    <button data-slot="button" data-mark="hidden" style="display: none">Hidden</button>
    <button data-slot="button" data-mark="disabled" disabled>Disabled</button>
    <span id="covered-wrap">
      <button data-slot="button" data-mark="covered">Covered</button>
      <span class="veil"></span>
    </span>
    <button data-slot="button" data-mark="moving" id="moving">Moving</button>
    <button data-slot="button" data-mark="multi" id="multi-a">Multi A</button>
    <button data-slot="button" data-mark="multi" id="multi-b">Multi B</button>
    <input type="checkbox" data-mark="multi-check" id="check-a">
    <input type="checkbox" data-mark="multi-check" id="check-b">
    <input type="text" value="a" data-mark="multi-clear" id="clear-a">
    <input type="text" value="b" data-mark="multi-clear" id="clear-b">
    <div data-mark="vis-ok">Ok</div>
    <div data-mark="vis-opacity" style="opacity: 0">Opacity</div>
    <div data-mark="vis-hidden" style="visibility: hidden">Hidden</div>
    <span style="visibility: hidden">
      <button data-mark="vis-inherited">Inherited</button>
    </span>
    <div data-mark="vis-zero" style="display: inline-block; width: 0; height: 0"></div>
    <button data-mark="vis-late" id="vis-late" style="display: none">Late</button>
    <button data-mark="text-ok">Hello World</button>
    <button data-mark="text-ci">Goodbye Moon</button>
    <button data-mark="text-ws">Alpha
      Beta</button>
    <button data-mark="text-exact">Delta Gamma</button>
    <button data-mark="text-regex">Epsilon Zeta</button>
    <button data-mark="text-script">Real<script>void 0;/*HiddenSecret*/</script></button>
    <input type="button" data-mark="text-input" value="Press Me">
    <div data-mark="text-nested">Outer <span data-mark="text-nested-inner">Inner</span></div>
    <button data-mark="accn-button">Press Send</button>
    <input type="button" data-mark="accn-value" value="Compute Totals">
    <label for="accn-label-input">Email address</label>
    <input id="accn-label-input" type="text" data-mark="accn-label">
    <input type="text" data-mark="accn-arialabel" aria-label="Search site">
    <span id="accn-lbl-a">Full</span> <span id="accn-lbl-b">Name</span>
    <input type="text" data-mark="accn-labelledby" aria-labelledby="accn-lbl-a accn-lbl-b">
    <input type="text" data-mark="accn-title" title="Hover hint">
    <label for="accn-order">Native Label</label>
    <input id="accn-order" type="text" data-mark="accn-order" aria-label="Aria Label" title="Title Hint">
    <button data-mark="accn-hidden">Save<span style="display: none"> and Delete</span></button>
    <input type="text" data-mark="accn-prefill" value="Prefilled" placeholder="Type here">
    <label for="lbl-input">Project name</label>
    <input id="lbl-input" type="text" data-mark="label-for">
    <label>City <input type="text" data-mark="label-wrap"></label>
    <span id="lbl-ref">Country</span>
    <input type="text" data-mark="label-labelledby" aria-labelledby="lbl-ref">
    <input type="text" data-mark="label-placeholder" placeholder="Not a label">
    <label for="lbl-multi">First</label>
    <label for="lbl-multi">Second</label>
    <input id="lbl-multi" type="text" data-mark="label-multi">
    <label for="ghost-id">Ghost Label</label>
    <span id="lbl-ref2">Region</span>
    <div data-mark="label-div" aria-labelledby="lbl-ref2" tabindex="0">x</div>
    <label for="lbl-hidden-span">Visible <span style="display: none">Secret</span></label>
    <input id="lbl-hidden-span" type="text" data-mark="label-hidden-span">
    <a href="#x" data-mark="role-link-anchor">Go there</a>
    <a data-mark="role-anchor-nohref">Not a link</a>
    <div role="button" tabindex="0" data-mark="role-div-button">Div Action</div>
    <input type="radio" aria-label="Notify me" data-mark="role-radio">
    <select data-mark="role-select" aria-label="Primary select"><option>One</option><option>Two</option></select>
    <select multiple data-mark="role-listbox"><option>Red</option><option>Blue</option></select>
    <h3 data-mark="role-h3">Section Title</h3>
    <input type="checkbox" checked aria-label="Checked box" data-mark="state-checked">
    <input type="checkbox" aria-label="Unchecked box" data-mark="state-unchecked">
    <button aria-pressed="true" data-mark="state-pressed">Toggle</button>
    <button aria-expanded="false" data-mark="state-collapsed">More options</button>
    <select data-mark="state-select"><option data-mark="state-opt-a" selected>Alpha</option><option data-mark="state-opt-b">Beta</option></select>
    <div role="button" style="display: none" data-mark="role-hidden-button">Ghost Action</div>
    <section id="alg-w1" data-mark="alg-w1">
      <button data-mark="alg-a1">Alpha One</button>
      <button data-mark="alg-a2">Alpha Two</button>
    </section>
    <section id="alg-w2" data-mark="alg-w2">
      <button data-mark="alg-b1">Alpha Three</button>
      <button data-mark="alg-b2">Alpha Four</button>
    </section>
    <section id="w8-scope" data-mark="w8-scope-root" data-w8-self="yes">
      <button data-testid="w8-plain" data-mark="w8-plain">Plain</button>
      <button data-testid="w8 has space" data-mark="w8-space">Spacey</button>
      <button data-testid='q"uote ] [ \\ end' data-mark="w8-special">Special</button>
      <button data-w8-a="1" data-w8-b="2" data-mark="w8-multi">Multi</button>
      <button data-w8-esc='say "hi" ok' data-mark="w8-esc">Quoted Value</button>
      <button data-w8-esc3="a]b" data-mark="w8-esc3">Unquoted Value</button>
    </section>
    <script>
      // The visibility matrix drives this explicitly: the cyNative baseline
      // reveals mid-retry so the retrying should('be.visible') can observe
      // the trap appear, while the immediate reads (harness isVisible, PW
      // isVisible) must have already resolved false.
      window.reveal = function () {
        document.getElementById('vis-late').style.display = 'inline-block';
      };
      window.clicks = [];
      document.querySelectorAll('button[data-mark]').forEach(function (el) {
        el.addEventListener('click', function () {
          window.clicks.push(el.dataset.mark);
        });
      });
      // check/uncheck fire change; clear fires input. Both marks are pushed
      // per affected element, so "acted on ALL vs FIRST" is observable.
      document.querySelectorAll('input[data-mark]').forEach(function (el) {
        el.addEventListener('change', function () {
          window.clicks.push(el.dataset.mark);
        });
        el.addEventListener('input', function () {
          window.clicks.push(el.dataset.mark);
        });
      });
      // The moving trap animates until 1000ms after load, then freezes: an
      // action attempt always starts inside the movement window and must
      // retry until stability instead of failing or clicking mid-motion.
      setTimeout(function () {
        document.getElementById('moving').style.animation = 'none';
      }, 1000);
      setTimeout(function () {
        var b = document.createElement('button');
        b.dataset.slot = 'button';
        b.dataset.mark = 'late';
        b.textContent = 'Late';
        b.addEventListener('click', function () {
          window.clicks.push('late');
        });
        document.body.append(b);
      }, 600);
    </script>
  </body>
</html>
`;