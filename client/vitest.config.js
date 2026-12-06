import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Компонентные тесты (Vitest + Testing Library); прежние тесты утилит идут через node --test
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', include: ['tests/ui/**/*.test.jsx'], setupFiles: ['tests/ui/setup.js'], globals: true },
});
