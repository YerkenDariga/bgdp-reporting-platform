import { defineConfig } from 'vite';

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1];
const configuredBase = process.env.VITE_BASE_PATH;
const base = configuredBase || (repositoryName && !repositoryName.endsWith('.github.io')
  ? `/${repositoryName}/`
  : '/');

export default defineConfig({ base });
