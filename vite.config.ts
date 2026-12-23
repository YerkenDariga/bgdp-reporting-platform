import { defineConfig } from 'vite';

const configuredBase = process.env.VITE_BASE_PATH;
// Relative assets work both at the repository path on github.io and at the
// root of the custom reports.baspanagroup.kz domain.
const base = configuredBase || './';

export default defineConfig({ base });
