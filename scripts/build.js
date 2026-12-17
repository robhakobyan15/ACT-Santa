import { cp, mkdir, rm, writeFile } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("index.html", "dist/index.html");
await cp("act-config.example.js", "dist/act-config.example.js");

const anonKey = process.env.SUPABASE_ANON_KEY || "";
await writeFile(
  "dist/act-config.js",
  `// Public browser configuration generated at build time.\\nwindow.ACT_CONFIG={supabaseUrl:${JSON.stringify(process.env.SUPABASE_URL || "https://egzjctpfrwxoaapggglc.supabase.co")},supabaseAnonKey:${JSON.stringify(anonKey)}};\\n`
);
