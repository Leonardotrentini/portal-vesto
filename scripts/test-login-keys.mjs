import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "fs";
import { loadEnv } from "./load-env.mjs";

loadEnv();

function parseEnv(path) {
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i < 0) continue;
    let v = line.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    v = v.replace(/\r$/, "").trim();
    out[line.slice(0, i)] = v;
  }
  return out;
}

const prod = parseEnv(".env.vercel.prod");
const url = "https://ovgjuyjdczbrbmgupbok.supabase.co";
const email = "leo@vesto.com";
const pass = "VestoLeo2026!";

async function tryLogin(label, key) {
  const c = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: pass });
  console.log(label, error ? `FAIL ${error.message} status=${error.status}` : `OK ${data.user.email}`);
}

await tryLogin("local anon", process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY);
await tryLogin("prod  anon", prod.VITE_SUPABASE_ANON_KEY);

const badUrl = createClient(url + "\r\n", prod.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const r = await badUrl.auth.signInWithPassword({ email, password: pass });
console.log("url with CR", r.error ? `FAIL ${r.error.message}` : "OK");

// Fetch live bundle anon and test
const js = await (await fetch("https://portalvesto.vercel.app/assets/index-Bdg7ZiEA.js")).text();
const m = js.match(/eyJhbGciOiJIUzI1NiIs[A-Za-z0-9_\-\.]+/);
if (m) {
  await tryLogin("bundle anon", m[0]);
}
