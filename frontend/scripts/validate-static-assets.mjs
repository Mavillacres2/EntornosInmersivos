import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
let count = 0;
function visit(directory) {
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isDirectory()) {
      visit(file);
      continue;
    }
    const extension = path.extname(file).toLowerCase();
    if (
      ![
        ".wav",
        ".glb",
        ".png",
        ".jpg",
        ".jpeg",
        ".svg",
        ".mp3",
        ".ogg",
      ].includes(extension)
    )
      continue;
    const data = fs.readFileSync(file);
    assert(data.length > 0, "Recurso vacío: " + file);
    if (extension === ".glb") {
      assert.equal(data.toString("ascii", 0, 4), "glTF", file);
      assert.equal(data.readUInt32LE(4), 2, file);
      assert.equal(data.readUInt32LE(8), data.length, file);
    }
    if (extension === ".wav") {
      assert.equal(data.toString("ascii", 0, 4), "RIFF", file);
      assert.equal(data.toString("ascii", 8, 12), "WAVE", file);
    }
    if (extension === ".png")
      assert.equal(
        data.subarray(0, 8).toString("hex"),
        "89504e470d0a1a0a",
        file,
      );
    if (extension === ".jpg" || extension === ".jpeg")
      assert.equal(data.subarray(0, 2).toString("hex"), "ffd8", file);
    if (extension === ".mp3")
      assert(
        data.toString("ascii", 0, 3) === "ID3" ||
          (data[0] === 255 && (data[1] & 224) === 224),
        file,
      );
    if (extension === ".ogg")
      assert.equal(data.toString("ascii", 0, 4), "OggS", file);
    if (extension === ".svg") assert(data.toString().includes("<svg"), file);
    count++;
  }
}
visit("public");
console.log("Recursos estáticos verificados: " + count);

const manifest = JSON.parse(
  fs.readFileSync("scripts/required-assets.json", "utf8"),
);
for (const file of manifest.required)
  assert(
    fs.existsSync(path.join("public", file)),
    "Recurso obligatorio ausente: " + file,
  );
for (const file of manifest.optionalProceduralAudio)
  if (!fs.existsSync(path.join("public", file)))
    console.log(
      "Audio opcional ausente; fallback procedural existente: " + file,
    );
