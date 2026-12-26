import { runCompliance } from './orchestrator/runCompliance.js';

/**
 * CLI entry point.  Usage:  npm run compliance
 */
runCompliance()
  .then(() => {
    console.log('Compliance run complete.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Compliance run failed:', err);
    process.exit(1);
  });
