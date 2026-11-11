/**
 * Starts the app for the perf/live scripts so each is a single command: a production build served
 * by `vite preview`, or the dev server. Uses a free port and returns its URL.
 */
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { build, createServer, preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** @param {{ mode?: 'preview' | 'dev' }} options */
export async function startApp({ mode = 'preview' } = {}) {
  const port = await freePort();
  if (mode === 'dev') {
    const server = await createServer({ root, logLevel: 'warn', server: { port, strictPort: true } });
    await server.listen();
    return { url: `http://localhost:${port}/`, close: () => server.close() };
  }
  console.error('Building the app…');
  await build({ root, logLevel: 'warn' });
  const server = await preview({ root, logLevel: 'warn', preview: { port, strictPort: true } });
  return {
    url: `http://localhost:${port}/`,
    close: () => new Promise((resolve) => server.httpServer.close(() => resolve())),
  };
}
