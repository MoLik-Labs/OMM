import { cp, copyFile, mkdir } from "node:fs/promises";
await mkdir("dist/public", { recursive: true });
await cp("public", "dist/public", { recursive: true });
await cp("data", "dist/data", { recursive: true });
await copyFile("dist/web/app.js", "dist/public/app.js");
await copyFile("../brand/resonance-mark.svg", "dist/public/mark.svg");
