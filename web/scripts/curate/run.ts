import { runCurate } from './curate';

// npx vite-node scripts/curate/run.ts [from] [to] [candidates per level]
const [from = '1', to = '100', budget = '60'] = process.argv.slice(2);
runCurate(Number(from), Number(to), Number(budget));
