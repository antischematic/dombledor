import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig } from 'cypress';
import { CONFORMANCE_FIXTURE } from './packages/conformance/src/fixture.ts';

const PORT = 45671;

export default defineConfig({
  e2e: {
    baseUrl: `http://localhost:${PORT}`,
    // Glob, not an explicit list: an explicit list silently skips new specs
    // (the oracle was invisible to `cypress run` for one session this way).
    specPattern: 'packages/*/src/**/*.cy.ts',
    supportFile: false,
    testTimeout: 20000,
    setupNodeEvents() {
      createServer(async (req, res) => {
        if (req.url === '/fixture.html') {
          const html = await readFile(
            join(process.cwd(), 'packages/cypress/src/fixture.html'),
          );
          res.writeHead(200, { 'content-type': 'text/html' });
          res.end(html);
        } else if (req.url === '/conformance.html') {
          res.writeHead(200, { 'content-type': 'text/html' });
          res.end(CONFORMANCE_FIXTURE);
        } else {
          res.writeHead(404);
          res.end();
        }
      }).listen(PORT);
    },
  },
});