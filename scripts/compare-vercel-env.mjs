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
    out[line.slice(0, i)] = v;
  }
  return out;
}

function refFromJwt(jwt) {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
    return { ref: payload.ref, role: payload.role };
  } catch (e) {
    return { err: e.message };
  }
}

const prod = parseEnv(".env.vercel.prod");
const localUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const localAnon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
const prodUrl = prod.VITE_SUPABASE_URL;
const prodAnon = prod.VITE_SUPABASE_ANON_KEY;

console.log("local url", localUrl);
console.log("prod  url", prodUrl);
console.log("urls equal", localUrl === prodUrl);
console.log("local jwt", refFromJwt(localAnon));
console.log("prod  jwt", refFromJwt(prodAnon));
console.log("anons equal", localAnon === prodAnon);
