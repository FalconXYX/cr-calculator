// Serves the app's source to the picture harness, with its cache kept in this folder.
import { fileURLToPath } from 'node:url';
export default { root: fileURLToPath(new URL('..', import.meta.url)), cacheDir: fileURLToPath(new URL('./.vite', import.meta.url)), server: { port: 5399, strictPort: true, host: '127.0.0.1' } };
