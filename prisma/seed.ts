/**
 * Development-only fake data, generated with Faker.
 *
 *   APP_ENV=development pnpm db:seed            # default 300 deals
 *   APP_ENV=development SEED_COUNT=1000 pnpm db:seed
 *
 * Safety rails (see SECURITY.md):
 *  - refuses to run unless APP_ENV is "development" or "test"
 *  - refuses if NODE_ENV is "production"
 *  - wipes only the tables it fills, and only after those checks pass
 * No real people, emails or records are ever generated: emails use example.com.
 */
import "dotenv/config";
import { faker } from "@faker-js/faker";
import { addDays, subDays } from "date-fns";
import { db } from "../src/lib/db";
import { resolveOwners } from "../src/lib/owners";
import type { Stage } from "../src/generated/prisma/enums";

const APP_ENV = process.env.APP_ENV;
if (process.env.NODE_ENV === "production" || !["development", "test"].includes(APP_ENV ?? "")) {
  console.error(`Refusing to seed: APP_ENV=${APP_ENV ?? "(unset)"}, NODE_ENV=${process.env.NODE_ENV ?? "(unset)"}. Set APP_ENV=development against a dev database.`);
  process.exit(1);
}
const SCHEMA = process.env.DB_SCHEMA ?? "public";
if (/prod|live|main/i.test(SCHEMA) && process.env.SEED_ALLOW_SCHEMA !== SCHEMA) {
  console.error(`Refusing to seed schema "${SCHEMA}": it looks like production. Seed a dev schema (DB_SCHEMA=dev).`);
  process.exit(1);
}

const COUNT = Math.min(Number(process.env.SEED_COUNT ?? 300), 10_000);
faker.seed(Number(process.env.SEED ?? 2026));

const AGENCIES: [string, string, number][] = [
  ["Department of Defense", "DoD", 60], ["Air Force", "USAF", 12], ["Navy", "USN", 5], ["Army", "USA", 5],
  ["Coast Guard", "USCG", 3], ["Defense Health Agency", "DHA", 3], ["Defense Commissary Agency", "DeCA", 2],
  ["Defense Information Systems Agency", "DISA", 6], ["Marine Corps", "USMC", 3],
];
const TEMPLATES = [
  "Provide, install, and maintain a new {bw} Ethernet lease between {a} and {b}",
  "Request a proposal under the EIS contract to start a {bw} commercial Internet Protocol Service (IPS) at {a}",
  "RFQ: Requirement to start a {bw} dedicated commercial lease between {a} and {b}",
  "Start an Other EIS Services service at Bldg. {n}, {a}",
  "Basic Agreement: submit a quote to provide a {bw} non-switched circuit at {a}",
  "Re-award / small business basic agreement for {bw} transport at {a}",
  "Start an Enterprise Infrastructure Solutions - Internet service at {a}",
  "Provide managed SD-WAN service for {a} on the EIS contract",
];
const BW = ["100MB", "1GB", "10GB", "100GB"];
const place = () => `${faker.location.city()}, ${faker.location.state({ abbreviated: true })}`;
const weighted = <T,>(pairs: [T, number][]) => faker.helpers.weightedArrayElement(pairs.map(([value, weight]) => ({ value, weight })));

async function main() {
  await db.$transaction([
    db.embedding.deleteMany(), db.documentChunk.deleteMany(), db.document.deleteMany(), db.job.deleteMany(), db.calendarLink.deleteMany(),
    db.userIntegration.deleteMany(), db.apiToken.deleteMany(),
    db.aiSettings.deleteMany(), db.note.deleteMany(), db.auditEvent.deleteMany(), db.stageChange.deleteMany(), db.opportunityOwner.deleteMany(),
    db.opportunity.deleteMany(), db.ownerAlias.deleteMany(), db.teamMember.deleteMany(),
    db.agency.deleteMany(), db.savedView.deleteMany(), db.syncRun.deleteMany(), db.user.deleteMany(),
  ]);

  await db.user.create({ data: { email: "dev@example.com", name: "Dev Developer", role: "DEVELOPER" } });
  const admin = await db.user.create({ data: { email: "admin@example.com", name: "Dev Admin", role: "ADMIN" } });
  const editor = await db.user.create({ data: { email: "user@example.com", name: "Dev User", role: "EDITOR" } });
  await db.user.create({ data: { email: "readonly@example.com", name: "Dev Read-only", role: "VIEWER" } });

  const members: { id: string; name: string }[] = [];
  for (let i = 0; i < 9; i++) {
    const first = faker.person.firstName();
    const last = faker.person.lastName();
    members.push(await db.teamMember.create({
      data: {
        name: `${first} ${last}`,
        email: faker.internet.email({ firstName: first, lastName: last, provider: "example.com" }).toLowerCase(),
        role: weighted([["PRIME", 5], ["SUB", 2], ["CONSULTANT", 1], ["SUPPORT", 1]] as const),
        capacity: faker.helpers.arrayElement([8, 10, 12, 15, 20]),
      },
    }));
  }
  await db.ownerAlias.create({ data: { raw: "TBD", meansUnassigned: true } });

  // Messy owner strings like the real tracker has, to exercise alias resolution.
  const first = (m: (typeof members)[number]) => m.name.split(" ")[0];
  const ownerStrings: [string, number][] = [
    ["TBD", 20], ["", 6],
    ...members.map((m) => [m.name, 6] as [string, number]),
    [`${first(members[0])}/${first(members[1])}`, 3],
    [`${members[2].name.split(" ")[0]} ${members[2].name.split(" ")[1][0]}`, 3],
    [`${members[3].name} & ${members[4].name}`, 2],
    [`${members[5].name}?`, 1], ["Army", 1], ["Field Office?", 1],
  ];

  const agencies = await Promise.all(AGENCIES.map(([name, shortName]) => db.agency.create({ data: { name, shortName } })));
  const now = new Date();

  for (let i = 0; i < COUNT; i++) {
    const createdAt = subDays(now, Math.floor(Math.pow(faker.number.float({ min: 0, max: 1 }), 0.6) * 300));
    const age = (+now - +createdAt) / 86_400_000;
    let stage = weighted<Stage>([["NEW", 45], ["UNDER_REVIEW", 5], ["STRATEGY", 4], ["PURSUING", 6], ["BID_PREP", 4], ["SUBMITTED", 10], ["WON", 4], ["LOST", 4], ["ARCHIVED", 22]]);
    if (age < 10 && ["WON", "LOST", "ARCHIVED"].includes(stage)) stage = "NEW";
    const dueDate = faker.datatype.boolean(0.93) ? addDays(createdAt, faker.number.int({ min: 10, max: 60 })) : null;
    const title = faker.helpers.arrayElement(TEMPLATES)
      .replace("{bw}", faker.helpers.arrayElement(BW)).replace("{a}", place()).replace("{b}", place())
      .replace("{n}", String(faker.number.int({ min: 100, max: 9999 })));
    const agency = weighted(agencies.map((a, j) => [a, AGENCIES[j][2]] as [typeof a, number]));
    const decidedish = !["NEW", "ARCHIVED"].includes(stage);
    const value = faker.datatype.boolean(decidedish ? 0.85 : 0.3)
      ? Math.round(faker.number.float({ min: 15_000, max: 2_500_000, fractionDigits: 0 }) / 1000) * 1000 : null;
    const ownerRaw = weighted(ownerStrings);
    const submittedAt = ["SUBMITTED", "WON", "LOST"].includes(stage) && dueDate ? subDays(dueDate, 1) : null;
    const decidedAt = ["WON", "LOST"].includes(stage) && submittedAt ? addDays(submittedAt, faker.number.int({ min: 10, max: 60 })) : null;
    const updatedAt = subDays(now, faker.number.int({ min: 0, max: Math.max(0, Math.min(Math.floor(age), 45)) }));
    const pursued = ["PURSUING", "BID_PREP", "SUBMITTED", "WON", "LOST"].includes(stage);
    const score = () => (pursued || faker.datatype.boolean(0.15) ? faker.number.int({ min: 1, max: 5 }) : null);

    const { memberIds } = await resolveOwners(db, ownerRaw);
    const path: Stage[] = ["NEW"];
    if (pursued) path.push("PURSUING");
    if (stage === "BID_PREP" || (["SUBMITTED", "WON", "LOST"].includes(stage) && faker.datatype.boolean())) path.push("BID_PREP");
    if (["SUBMITTED", "WON", "LOST"].includes(stage)) path.push("SUBMITTED");
    if (!path.includes(stage)) path.push(stage);

    await db.opportunity.create({
      data: {
        ideasId: `HC${faker.string.numeric(6)}${faker.helpers.arrayElement(["RA", "QA"])}${faker.string.numeric(3)}-${i}`,
        tsrNumber: `${faker.string.alpha({ length: 2, casing: "upper" })}${faker.string.numeric(2)}${faker.date.month({ abbreviated: true }).toUpperCase()}26${faker.string.numeric(4)}`,
        title, description: faker.datatype.boolean(0.6) ? faker.lorem.paragraph() : null,
        agencyId: agency.id, stage, estimatedValue: value, dueDate,
        closeDate: decidedAt ?? (dueDate ? addDays(dueDate, 30) : null), ownerRaw: ownerRaw || null,
        probability: ["PURSUING", "BID_PREP", "SUBMITTED"].includes(stage) && faker.datatype.boolean(0.6) ? faker.helpers.arrayElement([20, 30, 40, 50, 60, 70]) : null,
        priority: faker.datatype.boolean(0.35) ? faker.helpers.arrayElement(["LOW", "MEDIUM", "HIGH"] as const) : null,
        contractingOffice: faker.datatype.boolean(0.5) ? faker.helpers.arrayElement(["DITCO Scott", "DITCO NCR", "DITCO Europe", "DITCO Pacific"]) : null,
        psmEmail: faker.datatype.boolean(0.3) ? faker.internet.email({ provider: "example.com" }).toLowerCase() : null,
        incumbent: faker.datatype.boolean(0.3) ? `${faker.company.name()} (fake)` : null,
        contractVehicle: "EIS", setAside: faker.datatype.boolean(0.2) ? "Small Business" : null,
        decision: pursued ? "PURSUE" : stage === "ARCHIVED" && faker.datatype.boolean(0.4) ? "NO_BID" : "UNDECIDED",
        decisionRationale: pursued ? faker.lorem.sentence() : null,
        decisionAt: pursued ? addDays(createdAt, 5) : null, decisionById: pursued ? editor.id : null,
        scoreCustomer: score(), scoreTechnical: score(), scoreCompetitive: score(), scorePrice: score(), scoreCapacity: score(),
        outcomeReason: decidedAt ? faker.helpers.arrayElement(stage === "WON"
          ? ["Lowest price", "Best technical approach", "Incumbent advantage"]
          : ["Price too high", "Competitor already on site", "Missed technical requirement", "Customer chose another vehicle"]) : null,
        awardValue: stage === "WON" && value ? value : null,
        createdAt, updatedAt, submittedAt, decidedAt,
        triagedAt: stage === "NEW" && age < 60 && faker.datatype.boolean(0.8) ? null : addDays(createdAt, 2),
        owners: { create: memberIds.map((id, k) => ({ teamMemberId: id, isLead: k === 0 })) },
        stageChanges: {
          create: path.map((s, k) => ({
            fromStage: k ? path[k - 1] : null, toStage: s,
            changedAt: k === 0 ? createdAt : new Date(+createdAt + ((+updatedAt - +createdAt) * k) / path.length),
          })),
        },
        notes: faker.datatype.boolean(0.25) ? { create: { body: faker.lorem.sentences(2), authorId: editor.id, createdAt: updatedAt } } : undefined,
      },
    });
  }

  await db.syncRun.create({ data: { source: "Faker dev seed", finishedAt: now, rowsRead: COUNT, created: COUNT, triggeredBy: admin.id } });
  await db.auditEvent.create({ data: { actorId: admin.id, action: "seed", entityType: "system", summary: `Loaded ${COUNT} fake opportunities (dev seed)` } });
  console.log(`Seeded ${await db.opportunity.count()} fake opportunities into APP_ENV=${APP_ENV}, schema=${SCHEMA}`);
}

main().finally(() => db.$disconnect());
