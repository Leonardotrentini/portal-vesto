import pg from "pg";
import { loadEnv } from "./load-env.mjs";

loadEnv();

const raw = process.env.DATABASE_URL;
if (!raw) {
  console.error("no DATABASE_URL");
  process.exit(1);
}

const u = new URL(raw.replace(/^postgres(ql)?:\/\//, "postgresql://"));
const password = decodeURIComponent(u.password);
const ref = "ovgjuyjdczbrbmgupbok";

const regions = [
  "sa-east-1",
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "eu-west-1",
  "eu-central-1",
  "ap-southeast-1",
];

const candidates = [];
for (const region of regions) {
  for (const aws of ["aws-0", "aws-1"]) {
    for (const port of [6543, 5432]) {
      candidates.push(
        `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${aws}-${region}.pooler.supabase.com:${port}/postgres`,
      );
      candidates.push(
        `postgresql://postgres:${encodeURIComponent(password)}@${aws}-${region}.pooler.supabase.com:${port}/postgres?options=reference%3D${ref}`,
      );
    }
  }
}
candidates.push(raw);

for (const cs of candidates) {
  const host = cs.replace(/:[^:@]+@/, ":***@").match(/@([^/?]+)/)?.[1];
  process.stdout.write(`Trying ${host} ... `);
  const client = new pg.Client({
    connectionString: cs,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    const r = await client.query("select current_database() as db, now() as t");
    console.log("OK", r.rows[0]);
    await client.end();
    console.log("WORKING_HOST=" + host);
    process.exit(0);
  } catch (e) {
    console.log("FAIL", e.code || "", String(e.message).slice(0, 120));
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}
console.error("Nenhum pooler conectou");
process.exit(1);
