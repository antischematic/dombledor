import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig } from 'cypress';
import { CONFORMANCE_FIXTURE } from './src/conformance/fixture.ts';

const PORT = 45671;

export default defineConfig({
  e2e: {
    baseUrl: `http://localhost:${PORT}`,
    // Probe/scratch specs were archived to
    // ~/IdeaProjects/govmetric-probe-archive-20261218.zip on 2026-12-18.
    specPattern: [
      'src/cypress/adapter.cy.ts',
      'src/conformance/conformance.cy.ts',
    ],
    supportFile: false,
    testTimeout: 20000,
    setupNodeEvents() {
      createServer(async (req, res) => {
        if (req.url === '/fixture.html') {
          const html = await readFile(
            join(process.cwd(), 'src/cypress/fixture.html'),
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