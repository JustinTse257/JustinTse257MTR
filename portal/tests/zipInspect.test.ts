import { describe, expect, it } from "vitest";
import {
  checkMinecraft1194Compat,
  extractMcTextComponent,
  inspectModJar,
  inspectResourcePackZip,
  MAX_DIRECT_UPLOAD_BYTES
} from "../src/client/zipInspect";

const ENC = new TextEncoder();

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream("deflate-raw");
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const doneWrite = writer.write(copy).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await doneWrite;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

/**
 * Builds a minimal valid ZIP archive (supports STORE=0 and DEFLATE=8) using pure Web APIs.
 */
async function buildTestZip(
  files: Array<{ name: string; content: string | Uint8Array; deflate?: boolean }>
): Promise<Uint8Array<ArrayBuffer>> {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = ENC.encode(f.name);
    const raw = typeof f.content === "string" ? ENC.encode(f.content) : f.content;
    const method = f.deflate ? 8 : 0;
    const payload = f.deflate ? await deflateRaw(raw) : raw;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfv = new DataView(lfh.buffer);
    lfv.setUint32(0, 0x04034b50, true);
    lfv.setUint16(4, 20, true);
    lfv.setUint16(8, method, true);
    lfv.setUint32(18, payload.byteLength, true);
    lfv.setUint32(22, raw.byteLength, true);
    lfv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, payload);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(10, method, true);
    cdv.setUint32(20, payload.byteLength, true);
    cdv.setUint32(24, raw.byteLength, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += lfh.byteLength + payload.byteLength;
  }

  const cdSize = cdParts.reduce((sum, p) => sum + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const all = [...localParts, ...cdParts, eocd];
  const totalLen = all.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(totalLen));
  let ptr = 0;
  for (const part of all) {
    out.set(part, ptr);
    ptr += part.byteLength;
  }
  return out;
}

const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);

describe("File.slice() ZIP / JAR inspector", () => {
  it("extracts fabric.mod.json (deflated), icon preview, client environment & MC 1.19.4 compat from .jar", async () => {
    const jarBytes = await buildTestZip([
      {
        name: "fabric.mod.json",
        deflate: true,
        content: JSON.stringify({
          schemaVersion: 1,
          id: "mtr-helper",
          name: "MTR Helper",
          version: "1.4.2",
          description: "§aClient-side helper for MTR 3.2.2",
          environment: "client",
          icon: "assets/mtr-helper/icon.png",
          depends: {
            fabricloader: ">=0.14.0",
            minecraft: "~1.19.4"
          }
        })
      },
      {
        name: "assets/mtr-helper/icon.png",
        content: TINY_PNG
      }
    ]);

    const res = await inspectModJar(new Blob([jarBytes]), "mtr-helper-1.4.2.jar");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.name).toBe("MTR Helper");
    expect(res.version).toBe("1.4.2");
    expect(res.description).toBe("Client-side helper for MTR 3.2.2");
    expect(res.environment).toBe("client");
    expect(res.mc1194Compat).toBe("compatible");
    expect(res.warningZh).toBeUndefined();
    expect(res.iconDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(res.exceedsDirectLimit).toBe(false);
  });

  it("warns when fabric.mod.json targets incompatible Minecraft version (e.g. 1.20.1)", async () => {
    const jarBytes = await buildTestZip([
      {
        name: "fabric.mod.json",
        content: JSON.stringify({
          id: "future-mod",
          name: "Future Mod",
          version: "2.0.0",
          depends: { minecraft: ">=1.20.1" }
        })
      }
    ]);
    const res = await inspectModJar(new Blob([jarBytes]), "future-mod.jar");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.mc1194Compat).toBe("incompatible");
    expect(res.warningZh).toContain("1.19.4");
  });

  it("blocks invalid ZIP/HTML files and .jar missing fabric.mod.json", async () => {
    const htmlFake = new Blob([ENC.encode("<html><body>403 Forbidden</body></html>")]);
    const r1 = await inspectModJar(htmlFake, "fake.jar");
    expect(r1.ok).toBe(false);

    const nonFabricJar = await buildTestZip([{ name: "META-INF/mods.toml", content: "modLoader='javafml'" }]);
    const r2 = await inspectModJar(new Blob([nonFabricJar]), "forge-only.jar");
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.errorZh).toContain("fabric.mod.json");
    }
  });

  it("parses .zip resource pack pack.mcmeta (JSON text component + pack.png) and checks pack_format === 13", async () => {
    const rpBytes = await buildTestZip([
      {
        name: "pack.mcmeta",
        deflate: true,
        content: JSON.stringify({
          pack: {
            pack_format: 13,
            description: {
              text: "§bHong Kong MTR ",
              extra: [{ text: "Signage Pack", color: "gold" }]
            }
          }
        })
      },
      {
        name: "pack.png",
        content: TINY_PNG
      }
    ]);

    const res = await inspectResourcePackZip(new Blob([rpBytes]), "HK_MTR_Signage.zip");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.name).toBe("HK MTR Signage");
    expect(res.description).toBe("Hong Kong MTR Signage Pack");
    expect(res.packFormat).toBe(13);
    expect(res.isPackFormat13).toBe(true);
    expect(res.warningZh).toBeUndefined();
    expect(res.iconDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("allows non-13 pack_format with yellow warning, and blocks missing/nested pack.mcmeta", async () => {
    const rpWarn = await buildTestZip([
      {
        name: "pack.mcmeta",
        content: JSON.stringify({ pack: { pack_format: 15, description: "Newer Pack" } })
      }
    ]);
    const rWarn = await inspectResourcePackZip(new Blob([rpWarn]), "newer.zip");
    expect(rWarn.ok).toBe(true);
    if (rWarn.ok) {
      expect(rWarn.isPackFormat13).toBe(false);
      expect(rWarn.warningZh).toContain("13");
    }

    const nestedZip = await buildTestZip([
      {
        name: "WrapperFolder/pack.mcmeta",
        content: JSON.stringify({ pack: { pack_format: 13, description: "Nested" } })
      }
    ]);
    const rNested = await inspectResourcePackZip(new Blob([nestedZip]), "nested.zip");
    expect(rNested.ok).toBe(false);
    if (!rNested.ok) {
      expect(rNested.errorZh).toContain("pack.mcmeta");
    }
  });

  it("evaluates Fabric MC 1.19.4 semver ranges and text components accurately", () => {
    expect(checkMinecraft1194Compat({ minecraft: "1.19.4" }).status).toBe("compatible");
    expect(checkMinecraft1194Compat({ minecraft: "1.19.x" }).status).toBe("compatible");
    expect(checkMinecraft1194Compat({ minecraft: ">=1.19.3 <1.20" }).status).toBe("compatible");
    expect(checkMinecraft1194Compat({ minecraft: ["1.19.2", "1.19.4"] }).status).toBe("compatible");
    expect(checkMinecraft1194Compat({ minecraft: ">=1.20" }).status).toBe("incompatible");
    expect(checkMinecraft1194Compat({ minecraft: "<=1.19.3" }).status).toBe("incompatible");
    expect(extractMcTextComponent(["§cRed ", { text: "Line" }])).toBe("Red Line");
    expect(MAX_DIRECT_UPLOAD_BYTES).toBe(95 * 1024 * 1024);
  });
});
