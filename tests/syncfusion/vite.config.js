import { defineConfig, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const testRoot = path.dirname(fileURLToPath(import.meta.url));
const jsxInJs = {
  name: 'rydeiq-test-jsx-in-js',
  enforce: 'pre',
  async transform(code, id) {
    if (/\/src\/.*\.js$/.test(id) && code.includes('<')) return transformWithEsbuild(code, id, { loader: 'jsx', jsx: 'automatic' });
    return null;
  },
};
export default defineConfig({
  root: path.resolve(testRoot, '../..'),
  plugins: [jsxInJs, react()],
  define: { 'process.env': JSON.stringify({ NODE_ENV: 'test' }) },
  resolve: { alias: [
    { find: 'firebase/firestore', replacement: path.resolve(testRoot, 'mocks/firestore.js') },
    { find: '../../services/firebase', replacement: path.resolve(testRoot, 'mocks/firebase.js') },
    { find: '../../syncfusion-license', replacement: path.resolve(testRoot, 'mocks/license.js') },
    { find: './RideCalendarFilterDialog', replacement: path.resolve(testRoot, 'mocks/EmptyDialog.jsx') },
    { find: './RideDetailsModal', replacement: path.resolve(testRoot, 'mocks/RideDetailsModal.jsx') },
    { find: './CreateRideModal', replacement: path.resolve(testRoot, 'mocks/EmptyDialog.jsx') },
    { find: './DriverTrackingPanel', replacement: path.resolve(testRoot, 'mocks/EmptyDialog.jsx') },
    { find: '../../services/driverAssignmentService', replacement: path.resolve(testRoot, 'mocks/driverAssignmentService.js') },
  ] },
  optimizeDeps: { entries: ['tests/syncfusion/fixture.html'], esbuildOptions: { loader: { '.js': 'jsx' } } },
  server: { host: '127.0.0.1', port: 4182, strictPort: true },
});

