import fs from "node:fs";
const version = process.argv[2];
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? ""))
  throw Error("Uso: npm run version:set -- 0.1.1");
for (const directory of [".", "frontend", "backend"])
  for (const name of ["package.json", "package-lock.json"]) {
    const file = directory + "/" + name;
    if (!fs.existsSync(file)) continue;
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    value.version = version;
    if (value.packages?.[""]) value.packages[""].version = version;
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
  }
fs.writeFileSync("VERSION", version + "\n");
