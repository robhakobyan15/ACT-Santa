import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("index.html", "dist/index.html");
await cp("act-config.js", "dist/act-config.js");
await cp("act-config.example.js", "dist/act-config.example.js");
