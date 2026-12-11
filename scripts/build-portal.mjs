import { build } from 'esbuild';
import { globSync } from 'node:fs';

// Commit the compiled files so consumers can pin this exact release without
// running installation scripts or fetching code at request time.
await build({
  entryPoints: ['portal/live-code.ts', 'portal/home-fields.ts', 'portal/contact-content.ts', 'portal/andaz-courses.ts', 'portal/andaz-planner.ts', 'portal/notes.ts', 'portal/admin-permissions.ts', 'portal/control-center.ts', 'portal/jetons.ts', 'portal/quiz-questions.ts', ...globSync('portal/api/*.ts'), ...globSync('portal/server/*.ts'), ...globSync('portal/talent/*.ts'), ...globSync('portal/uniludo/*.ts'), ...globSync('portal/client/utils/{entry,quiz-time,jalali,erae-model,erae-attendance,account-fields,csv,service-time}.ts')],
  outdir: 'portal/dist',
  outbase: 'portal',
  platform: 'node',
  format: 'esm',
  target: 'es2022',
});
