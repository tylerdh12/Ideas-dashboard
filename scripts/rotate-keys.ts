/**
 * Creates a new data encryption key (wrapped by KMS or the local master key). New writes use the
 * newest key; older values stay readable with their own key. Run on a schedule (e.g. every 90 days)
 * or right away if a key may be exposed.
 *   pnpm keys:rotate
 */
import "dotenv/config";
import { createDataKey } from "../src/lib/field-encryption";
import { rawDb } from "../src/lib/db";

createDataKey(rawDb as never).then((k) => {
  console.log(`New data key ${k.id} (${k.provider}). New writes use it from now on.`);
  process.exit(0);
}).catch((e) => { console.error(e.message); process.exit(1); });
