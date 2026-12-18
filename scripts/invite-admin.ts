/**
 * Bootstraps the first Admin in a fresh environment (production included), since only admins can
 * invite and nobody exists yet. Run once from the app container:
 *   pnpm admin:invite someone@agency.example "Their Name"
 * They then sign in with their own Workspaces token; the email must match.
 */
import "dotenv/config";
import { db } from "../src/lib/db";
import { audit } from "../src/lib/audit";

async function main() {
  const [email, ...nameParts] = process.argv.slice(2);
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error('Usage: pnpm admin:invite <email> "<name>"');
    process.exit(1);
  }
  const lower = email.toLowerCase();
  const name = nameParts.join(" ") || null;
  const user = await db.user.upsert({
    where: { email: lower },
    update: { role: "ADMIN", active: true, ...(name ? { name } : {}) },
    create: { email: lower, name, role: "ADMIN", active: true },
  });
  await audit({ actorId: null, action: "user.bootstrap_admin", entityType: "User", entityId: user.id, summary: "Admin invited from the command line" });
  console.log(`Admin ready (${user.id}). They can sign in now.`);
  process.exit(0);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
