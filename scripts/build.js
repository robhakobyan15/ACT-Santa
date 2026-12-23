import { cp, mkdir, rm, writeFile } from "node:fs/promises";

const outputDirectory = process.env.ACT_BUILD_OUTPUT === "test" ? ".act-build-test" : "dist";
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await cp("index.html", `${outputDirectory}/index.html`);
await cp("act-config.example.js", `${outputDirectory}/act-config.example.js`);
await cp("application-url.js", `${outputDirectory}/application-url.js`);

const anonKey = process.env.SUPABASE_ANON_KEY || "";
await writeFile(
  `${outputDirectory}/act-config.js`,
  `// Public browser configuration generated at build time.\nwindow.ACT_CONFIG={supabaseUrl:${JSON.stringify(process.env.SUPABASE_URL || "https://egzjctpfrwxoaapggglc.supabase.co")},supabaseAnonKey:${JSON.stringify(anonKey)}};\n`
);
