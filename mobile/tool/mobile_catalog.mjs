// Keep the original renderer and the independent web rules, but supply the
// production mobile placements to both, including local portal corrections.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { resolve } from 'node:path';

export function readCampaign() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  // Reject invalid designs before writing either fixtures or baked artwork.
  return execFileSync(process.env.DART ?? 'dart', ['tool/validate_campaign.dart','--json'], {cwd: root, encoding:'utf8', maxBuffer: 64*1024*1024});
}

export function mobileCatalog(original) {
  const levels = JSON.parse(readCampaign());
  const target = resolve(original, 'src/levels/curatedLevels.json');
  return {
    name: 'mobile-campaign',
    async load(id) {
      if (id !== target) return null;
      return JSON.stringify(levels.map(({ woodBlocks, ...board }) => ({ ...board, rubbers: woodBlocks })));
    },
  };
}
