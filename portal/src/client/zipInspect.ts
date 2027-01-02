export const MAX_DIRECT_UPLOAD_BYTES = 95 * 1024 * 1024; // 95 MiB

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export interface ModJarInspectSuccess {
  ok: true;
  kind: "mod";
  fileName: string;
  fileSize: number;
  exceedsDirectLimit: boolean;
  modId: string;
  name: string;
  version: string;
  description: string;
  environment?: "client" | "server" | "*";
  iconDataUrl?: string;
  mcDependsRaw?: string;
  mc1194Compat: "compatible" | "incompatible" | "unknown";
  dependsKeys?: string[];
  conflicts?: string[];
  modMenuBadges?: string[];
  suggestedCategoryId?: string;
  warningZh?: string;
  warningEn?: string;
}

export interface ResourcePackZipInspectSuccess {
  ok: true;
  kind: "resourcepack";
  fileName: string;
  fileSize: number;
  exceedsDirectLimit: boolean;
  name: string;
  description: string;
  packFormat?: number;
  isPackFormat13: boolean;
  mtrResourceKeys?: string[];
  suggestedCategoryId?: string;
  iconDataUrl?: string;
  warningZh?: string;
  warningEn?: string;
}

export interface ZipInspectError {
  ok: false;
  errorZh: string;
  errorEn: string;
}

export type ModJarInspectResult = ModJarInspectSuccess | ZipInspectError;
export type ResourcePackZipInspectResult = ResourcePackZipInspectSuccess | ZipInspectError;

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: false });
const MAX_EOCD_SCAN_BYTES = 65557; // 22-byte EOCD + 65535-byte max comment
const MAX_CENTRAL_DIR_BYTES = 16 * 1024 * 1024; // 16 MiB safety cap for central directory
const MAX_META_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB safety cap for json/icon extraction

async function readSliceBytes(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  const safeStart = Math.max(0, Math.min(blob.size, start));
  const safeEnd = Math.max(safeStart, Math.min(blob.size, end));
  const slice = blob.slice(safeStart, safeEnd);
  const buf = await slice.arrayBuffer();
  return new Uint8Array(buf);
}

function readUint64AsNumber(view: DataView, offset: number): number {
  const lo = view.getUint32(offset, true);
  const hi = view.getUint32(offset + 4, true);
  return hi * 4294967296 + lo;
}

function isZipHeaderSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // Standard Local File Header PK\x03\x04 or empty archive PK\x05\x06
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06))
  );
}

/**
 * Reads only the ZIP file header and Central Directory via Blob.slice()
 * so 120MB–500MB archives are inspected instantly without loading the archive into RAM.
 */
export async function readZipCentralDirectory(blob: Blob): Promise<ZipEntryMeta[]> {
  if (blob.size < 22) {
    throw new Error("NOT_ZIP");
  }

  const head = await readSliceBytes(blob, 0, 4);
  if (!isZipHeaderSignature(head)) {
    throw new Error("NOT_ZIP");
  }

  const tailSize = Math.min(blob.size, MAX_EOCD_SCAN_BYTES);
  const tailStart = blob.size - tailSize;
  const tail = await readSliceBytes(blob, tailStart, blob.size);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

  let eocdOffset = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (
      tail[i] === 0x50 &&
      tail[i + 1] === 0x4b &&
      tail[i + 2] === 0x05 &&
      tail[i + 3] === 0x06
    ) {
      const commentLen = tailView.getUint16(i + 20, true);
      if (i + 22 + commentLen === tail.length) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset < 0) {
    throw new Error("NO_EOCD");
  }

  let totalEntries = tailView.getUint16(eocdOffset + 10, true);
  let cdSize = tailView.getUint32(eocdOffset + 12, true);
  let cdOffset = tailView.getUint32(eocdOffset + 16, true);

  // Handle ZIP64 EOCD when standard fields overflow 32-bit / 16-bit bounds
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || totalEntries === 0xffff) {
    const locatorPos = eocdOffset - 20;
    if (
      locatorPos >= 0 &&
      tail[locatorPos] === 0x50 &&
      tail[locatorPos + 1] === 0x4b &&
      tail[locatorPos + 2] === 0x06 &&
      tail[locatorPos + 3] === 0x07
    ) {
      const zip64EocdAbsOffset = readUint64AsNumber(tailView, locatorPos + 8);
      if (zip64EocdAbsOffset >= 0 && zip64EocdAbsOffset + 56 <= blob.size) {
        const z64 = await readSliceBytes(blob, zip64EocdAbsOffset, zip64EocdAbsOffset + 56);
        const z64View = new DataView(z64.buffer, z64.byteOffset, z64.byteLength);
        if (z64[0] === 0x50 && z64[1] === 0x4b && z64[2] === 0x06 && z64[3] === 0x06) {
          totalEntries = readUint64AsNumber(z64View, 32);
          cdSize = readUint64AsNumber(z64View, 40);
          cdOffset = readUint64AsNumber(z64View, 48);
        }
      }
    }
  }

  if (cdSize > MAX_CENTRAL_DIR_BYTES || cdOffset < 0 || cdOffset + cdSize > blob.size) {
    throw new Error("INVALID_CD");
  }

  const cdBytes = await readSliceBytes(blob, cdOffset, cdOffset + cdSize);
  const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);
  const entries: ZipEntryMeta[] = [];

  let ptr = 0;
  while (ptr + 46 <= cdBytes.length && entries.length < Math.max(totalEntries, 200000)) {
    if (
      cdBytes[ptr] !== 0x50 ||
      cdBytes[ptr + 1] !== 0x4b ||
      cdBytes[ptr + 2] !== 0x01 ||
      cdBytes[ptr + 3] !== 0x02
    ) {
      break;
    }

    const compressionMethod = cdView.getUint16(ptr + 10, true);
    let compressedSize = cdView.getUint32(ptr + 20, true);
    let uncompressedSize = cdView.getUint32(ptr + 24, true);
    const fileNameLen = cdView.getUint16(ptr + 28, true);
    const extraLen = cdView.getUint16(ptr + 30, true);
    const commentLen = cdView.getUint16(ptr + 32, true);
    let localHeaderOffset = cdView.getUint32(ptr + 42, true);

    const nameStart = ptr + 46;
    const extraStart = nameStart + fileNameLen;
    const nextPtr = extraStart + extraLen + commentLen;
    if (nextPtr > cdBytes.length) break;

    const rawName = UTF8_DECODER.decode(cdBytes.subarray(nameStart, extraStart));
    const normName = rawName.replace(/\\/g, "/").replace(/^\.\//, "");

    // Parse ZIP64 extra field (header ID 0x0001) if any 32-bit field is sentinel 0xffffffff
    if (
      extraLen >= 4 &&
      (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff)
    ) {
      let ep = extraStart;
      const extraEnd = extraStart + extraLen;
      while (ep + 4 <= extraEnd) {
        const headerId = cdView.getUint16(ep, true);
        const dataSize = cdView.getUint16(ep + 2, true);
        ep += 4;
        if (ep + dataSize > extraEnd) break;
        if (headerId === 0x0001) {
          let cursor = ep;
          if (uncompressedSize === 0xffffffff && cursor + 8 <= ep + dataSize) {
            uncompressedSize = readUint64AsNumber(cdView, cursor);
            cursor += 8;
          }
          if (compressedSize === 0xffffffff && cursor + 8 <= ep + dataSize) {
            compressedSize = readUint64AsNumber(cdView, cursor);
            cursor += 8;
          }
          if (localHeaderOffset === 0xffffffff && cursor + 8 <= ep + dataSize) {
            localHeaderOffset = readUint64AsNumber(cdView, cursor);
          }
          break;
        }
        ep += dataSize;
      }
    }

    entries.push({
      name: normName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset
    });

    ptr = nextPtr;
  }

  return entries;
}

async function inflateRawBytes(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("NO_DECOMPRESSION_STREAM");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writeBuf = new Uint8Array(compressed.byteLength);
  writeBuf.set(compressed);
  const writePromise = writer
    .write(writeBuf)
    .then(() => writer.close())
    .catch(() => {});

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error("ENTRY_TOO_LARGE");
        }
        chunks.push(value);
      }
    }
  } finally {
    await writePromise;
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

export async function extractZipEntryBytes(
  blob: Blob,
  entry: ZipEntryMeta,
  maxBytes = MAX_META_FILE_BYTES
): Promise<Uint8Array> {
  if (entry.compressedSize > maxBytes || entry.uncompressedSize > maxBytes) {
    throw new Error("ENTRY_TOO_LARGE");
  }
  if (entry.localHeaderOffset + 30 > blob.size) {
    throw new Error("INVALID_LOCAL_HEADER");
  }
  const lfh = await readSliceBytes(blob, entry.localHeaderOffset, entry.localHeaderOffset + 30);
  if (lfh[0] !== 0x50 || lfh[1] !== 0x4b || lfh[2] !== 0x03 || lfh[3] !== 0x04) {
    throw new Error("INVALID_LOCAL_HEADER");
  }
  const lfhView = new DataView(lfh.buffer, lfh.byteOffset, lfh.byteLength);
  const nameLen = lfhView.getUint16(26, true);
  const extraLen = lfhView.getUint16(28, true);
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > blob.size) {
    throw new Error("INVALID_ENTRY_BOUNDS");
  }

  const rawData = await readSliceBytes(blob, dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return rawData;
  }
  if (entry.compressionMethod === 8) {
    return inflateRawBytes(rawData, maxBytes);
  }
  throw new Error(`UNSUPPORTED_METHOD_${entry.compressionMethod}`);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function guessImageMime(path: string, bytes: Uint8Array): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  const lower = path.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/png";
}

function stripMcFormattingRaw(raw: string): string {
  return raw.replace(/§[0-9a-fk-orA-FK-OR]/g, "").replace(/\r\n?/g, "\n");
}

function stripMcFormatting(raw: string): string {
  return stripMcFormattingRaw(raw).trim();
}

function extractRawMcText(value: unknown): string {
  if (typeof value === "string") {
    return stripMcFormattingRaw(value);
  }
  if (Array.isArray(value)) {
    return value.map((part) => extractRawMcText(part)).join("");
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const own =
      typeof rec.text === "string"
        ? stripMcFormattingRaw(rec.text)
        : typeof rec.translate === "string"
          ? stripMcFormattingRaw(rec.translate)
          : "";
    const extra = Array.isArray(rec.extra)
      ? rec.extra.map((part) => extractRawMcText(part)).join("")
      : "";
    return `${own}${extra}`;
  }
  return "";
}

/**
 * Extracts plain readable text from a Minecraft pack.mcmeta description
 * (handles plain string, JSON text component object, or component array).
 */
export function extractMcTextComponent(value: unknown): string {
  return extractRawMcText(value).trim();
}

type SemVerTuple = [number, number, number];

function parseVersionTuple(raw: string): SemVerTuple | null {
  const cleaned = raw.trim().replace(/^v/i, "").split(/[-+]/)[0];
  const m = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
  if (!m) return null;
  return [Number(m[1]), m[2] !== undefined ? Number(m[2]) : 0, m[3] !== undefined ? Number(m[3]) : 0];
}

function compareSemVer(a: SemVerTuple, b: SemVerTuple): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

const TARGET_MC_1194: SemVerTuple = [1, 19, 4];

function matchesSingleMcPredicate(predicate: string): boolean | null {
  const p = predicate.trim();
  if (!p || p === "*" || p.toLowerCase() === "x") return true;

  // Wildcard patterns like 1.19.x / 1.19.* / 1.x
  const wildcard = p.match(/^(\d+)(?:\.(\d+|[xX*]))?(?:\.([xX*]))$/);
  if (wildcard) {
    const major = Number(wildcard[1]);
    if (major !== TARGET_MC_1194[0]) return false;
    if (!wildcard[2] || /[xX*]/.test(wildcard[2])) return true;
    return Number(wildcard[2]) === TARGET_MC_1194[1];
  }

  // Tilde range (~1.19 -> >=1.19.0 <1.20.0; ~1.19.4 -> >=1.19.4 <1.20.0 in Fabric)
  if (p.startsWith("~")) {
    const baseStr = p.slice(1).trim();
    const parts = baseStr.split(".");
    const base = parseVersionTuple(baseStr);
    if (!base) return null;
    if (parts.length === 1) {
      return TARGET_MC_1194[0] === base[0];
    }
    const upper: SemVerTuple = [base[0], base[1] + 1, 0];
    return compareSemVer(TARGET_MC_1194, base) >= 0 && compareSemVer(TARGET_MC_1194, upper) < 0;
  }

  // Caret range (^1.19 -> >=1.19.0 <2.0.0)
  if (p.startsWith("^")) {
    const base = parseVersionTuple(p.slice(1));
    if (!base) return null;
    const upper: SemVerTuple = [base[0] + 1, 0, 0];
    return compareSemVer(TARGET_MC_1194, base) >= 0 && compareSemVer(TARGET_MC_1194, upper) < 0;
  }

  // Comparison operators
  const cmp = p.match(/^(>=|<=|>|<|=)\s*(.+)$/);
  if (cmp) {
    const op = cmp[1];
    const rhsRaw = cmp[2].trim();
    if (/[xX*]/.test(rhsRaw)) {
      const base = parseVersionTuple(rhsRaw.replace(/[xX*]/g, "0"));
      if (!base) return null;
      const d = compareSemVer(TARGET_MC_1194, base);
      if (op === ">=") return d >= 0;
      if (op === ">") return d > 0;
      if (op === "<=") return d <= 0;
      if (op === "<") return d < 0;
      return d === 0;
    }
    const rhs = parseVersionTuple(rhsRaw);
    if (!rhs) return null;
    const d = compareSemVer(TARGET_MC_1194, rhs);
    if (op === ">=") return d >= 0;
    if (op === ">") return d > 0;
    if (op === "<=") return d <= 0;
    if (op === "<") return d < 0;
    return d === 0;
  }

  // Exact version (e.g. "1.19.4" or "1.19")
  const exact = parseVersionTuple(p);
  if (!exact) return null;
  if (p.split(".").length === 2) {
    return TARGET_MC_1194[0] === exact[0] && TARGET_MC_1194[1] === exact[1];
  }
  return compareSemVer(TARGET_MC_1194, exact) === 0;
}

function matchesMcRangeExpression(expr: string): boolean | null {
  const trimmed = expr.trim();
  if (!trimmed) return null;
  // Support Fabric "||" OR separator inside a single string
  const orBranches = trimmed.split(/\s*\|\|\s*/).filter(Boolean);
  let sawKnown = false;
  for (const branch of orBranches) {
    // Space-separated predicates inside one branch are AND-ed (e.g. ">=1.19.3 <1.20")
    const normalized = branch.replace(/(>=|<=|>|<|=)\s+/g, "$1");
    const tokens = normalized.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    let branchAllTrue = true;
    let branchHasKnown = false;
    for (const tok of tokens) {
      const m = matchesSingleMcPredicate(tok);
      if (m === null) continue;
      branchHasKnown = true;
      sawKnown = true;
      if (!m) {
        branchAllTrue = false;
        break;
      }
    }
    if (branchHasKnown && branchAllTrue) {
      return true;
    }
  }
  return sawKnown ? false : null;
}

export function checkMinecraft1194Compat(depends: Record<string, unknown> | undefined): {
  status: "compatible" | "incompatible" | "unknown";
  raw?: string;
} {
  if (!depends || typeof depends !== "object") {
    return { status: "unknown" };
  }
  const mcDep = depends.minecraft;
  if (typeof mcDep === "string" && mcDep.trim()) {
    const res = matchesMcRangeExpression(mcDep);
    return {
      status: res === true ? "compatible" : res === false ? "incompatible" : "unknown",
      raw: mcDep.trim()
    };
  }
  if (Array.isArray(mcDep)) {
    const list = mcDep.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    if (list.length === 0) return { status: "unknown" };
    let sawKnown = false;
    for (const expr of list) {
      const res = matchesMcRangeExpression(expr);
      if (res === true) {
        return { status: "compatible", raw: list.join(" || ") };
      }
      if (res === false) sawKnown = true;
    }
    return { status: sawKnown ? "incompatible" : "unknown", raw: list.join(" || ") };
  }
  return { status: "unknown" };
}

function resolveFabricIconPath(iconField: unknown): string | undefined {
  if (typeof iconField === "string" && iconField.trim()) {
    return iconField.trim().replace(/^\.?\//, "");
  }
  if (iconField && typeof iconField === "object" && !Array.isArray(iconField)) {
    const rec = iconField as Record<string, unknown>;
    const sortedKeys = Object.keys(rec)
      .map((k) => ({ k, num: Number(k) || 0 }))
      .sort((a, b) => b.num - a.num);
    for (const { k } of sortedKeys) {
      const val = rec[k];
      if (typeof val === "string" && val.trim()) {
        return val.trim().replace(/^\.?\//, "");
      }
    }
  }
  return undefined;
}

function cleanFileStem(fileName: string): string {
  return fileName
    .replace(/\.(jar|zip)$/i, "")
    .replace(/[_]+/g, " ")
    .trim();
}

export function suggestModCategoryId(input: {
  modId?: string;
  name?: string;
  environment?: string;
  dependsKeys?: string[];
  modMenuBadges?: string[];
  modrinthCategories?: string[];
}): string {
  const deps = (input.dependsKeys || []).map((k) => k.toLowerCase());
  const badges = (input.modMenuBadges || []).map((b) => b.toLowerCase());
  const mrCats = (input.modrinthCategories || []).map((c) => c.toLowerCase());
  const idLow = (input.modId || "").toLowerCase();
  const nameLow = (input.name || "").toLowerCase();
  const combined = `${idLow} ${nameLow}`;

  if (idLow === "mtr" || deps.includes("mtr") || nameLow.includes("mtr") || nameLow.includes("minecraft transit railway")) {
    return "mtr-core";
  }
  if (
    badges.includes("library") ||
    mrCats.includes("library") ||
    /\b(fabric[-_\s]*api|architectury|cloth[-_\s]*config|balm|collective|yungs?[-_\s]*api|yung['’]?s\s+api)\b/.test(
      combined
    )
  ) {
    return "library";
  }
  if (
    mrCats.includes("audio") ||
    /dynamic[-_\s]*sound[-_\s]*filters?|sound[-_\s]*physics|ambientsounds|presence[-_\s]*footsteps|sound[-_\s]*remastered/.test(
      combined
    )
  ) {
    return "audio";
  }
  // Check Visuals & Shaders before Performance so Sodium Extra / Reese's Sodium Options /
  // Sodium Blending Registry / Indium / Iris do not get caught by generic "sodium".
  if (
    mrCats.includes("graphics") ||
    /\biris\b|iris[-_\s]*shaders?|indium|sodium[-_\s]*extra|reese['’]?s[-_\s]*sodium|reeses[-_\s]*sodium|sodium[-_\s]*blending|continuity|lambdynamiclights|animatica|citresewn|shader/.test(
      combined
    )
  ) {
    return "visuals";
  }
  if (
    mrCats.some((c) => c === "optimization" || c === "cursed") ||
    /sodium|lithium|phosphor|starlight|krypton|lazydfu|smooth[-_\s]*boot|lazy[-_\s]*language[-_\s]*loader|ferrite|entityculling|modernfix|immediatelyfast|c2me|noisium|memoryleakfix/.test(
      combined
    )
  ) {
    return "performance";
  }
  if (
    mrCats.some((c) => c === "utility" || c === "management" || c === "social" || c === "storage" || c === "decoration") ||
    input.environment === "client"
  ) {
    return "utility";
  }
  return "";
}

export function suggestResourcePackCategoryId(input: {
  mtrResourceKeys?: string[];
  name?: string;
  modrinthCategories?: string[];
}): string {
  const keys = (input.mtrResourceKeys || []).map((k) => k.toLowerCase());
  if (keys.includes("vehicles") || keys.includes("custom_trains")) {
    return "mtr-vehicles";
  }
  if (keys.includes("signs") || keys.includes("rails") || keys.includes("objects") || keys.includes("lifts")) {
    return "mtr-decor";
  }
  const n = (input.name || "").toLowerCase();
  if (/train|mtr|rail|metro|tram|bus|fleet|載具|列車|鐵路/.test(n)) {
    return "mtr-vehicles";
  }
  if (/sign|station|decor|站牌|裝飾|標誌/.test(n)) {
    return "mtr-decor";
  }
  return "general-pack";
}

/**
 * Inspects a Fabric .jar mod using File.slice() without loading the whole file into memory.
 */
export async function inspectModJar(file: Blob, explicitName?: string): Promise<ModJarInspectResult> {
  const fileName = explicitName || ("name" in file && typeof (file as File).name === "string" ? (file as File).name : "mod.jar");
  const lower = fileName.toLowerCase();
  if (!lower.endsWith(".jar")) {
    return {
      ok: false,
      errorZh: "請選擇 .jar 格式的 Fabric 模組檔案。",
      errorEn: "Please select a .jar Fabric mod file."
    };
  }

  let entries: ZipEntryMeta[];
  try {
    entries = await readZipCentralDirectory(file);
  } catch {
    return {
      ok: false,
      errorZh: "此檔案不是有效的 ZIP / JAR 壓縮檔（檔頭或目錄結構損毀），已阻擋上傳。",
      errorEn: "This file is not a valid ZIP / JAR archive (corrupted header or central directory)."
    };
  }

  const metaEntry = entries.find((e) => e.name === "fabric.mod.json");
  if (!metaEntry) {
    return {
      ok: false,
      errorZh: "此 .jar 缺少 fabric.mod.json（可能並非 Fabric 模組，例如 Forge 模組或已損毀檔案），已阻擋。",
      errorEn: "Missing fabric.mod.json inside this .jar (not a valid Fabric mod)."
    };
  }

  let parsed: Record<string, unknown>;
  try {
    const rawBytes = await extractZipEntryBytes(file, metaEntry, 1024 * 1024);
    const jsonText = UTF8_DECODER.decode(rawBytes).replace(/^\uFEFF/, "");
    const obj = JSON.parse(jsonText);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      throw new Error("NOT_OBJECT");
    }
    parsed = obj as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      errorZh: "無法解析此模組內的 fabric.mod.json，請確認檔案完整無損。",
      errorEn: "Failed to parse fabric.mod.json inside this .jar."
    };
  }

  const modId = typeof parsed.id === "string" ? parsed.id.trim() : "";
  const name =
    (typeof parsed.name === "string" && parsed.name.trim()) ||
    modId ||
    cleanFileStem(fileName);
  const version = typeof parsed.version === "string" ? parsed.version.trim() : "";
  const description = typeof parsed.description === "string" ? stripMcFormatting(parsed.description) : "";
  const envRaw = typeof parsed.environment === "string" ? parsed.environment.trim().toLowerCase() : "";
  const environment: "client" | "server" | "*" | undefined =
    envRaw === "client" || envRaw === "server" || envRaw === "*" ? envRaw : undefined;

  const depends =
    parsed.depends && typeof parsed.depends === "object" && !Array.isArray(parsed.depends)
      ? (parsed.depends as Record<string, unknown>)
      : undefined;
  const dependsKeys = depends ? Object.keys(depends) : [];

  const breaksObj =
    parsed.breaks && typeof parsed.breaks === "object" && !Array.isArray(parsed.breaks)
      ? (parsed.breaks as Record<string, unknown>)
      : undefined;
  const conflictsObj =
    parsed.conflicts && typeof parsed.conflicts === "object" && !Array.isArray(parsed.conflicts)
      ? (parsed.conflicts as Record<string, unknown>)
      : undefined;
  const conflicts = Array.from(
    new Set([
      ...(breaksObj ? Object.keys(breaksObj) : []),
      ...(conflictsObj ? Object.keys(conflictsObj) : [])
    ])
  ).filter(Boolean);

  let modMenuBadges: string[] = [];
  if (parsed.custom && typeof parsed.custom === "object" && !Array.isArray(parsed.custom)) {
    const modmenu = (parsed.custom as Record<string, unknown>).modmenu;
    if (modmenu && typeof modmenu === "object" && !Array.isArray(modmenu)) {
      const badges = (modmenu as Record<string, unknown>).badges;
      if (Array.isArray(badges)) {
        modMenuBadges = badges.filter((b): b is string => typeof b === "string" && b.trim().length > 0);
      }
    }
  }

  const suggestedCategoryId = suggestModCategoryId({
    modId,
    name,
    environment,
    dependsKeys,
    modMenuBadges
  });

  const compat = checkMinecraft1194Compat(depends);

  let iconDataUrl: string | undefined;
  const iconPath = resolveFabricIconPath(parsed.icon);
  if (iconPath) {
    const iconEntry =
      entries.find((e) => e.name === iconPath) ||
      entries.find((e) => e.name.toLowerCase() === iconPath.toLowerCase());
    if (iconEntry && iconEntry.uncompressedSize <= 1024 * 1024) {
      try {
        const iconBytes = await extractZipEntryBytes(file, iconEntry, 1024 * 1024);
        const mime = guessImageMime(iconEntry.name, iconBytes);
        iconDataUrl = `data:${mime};base64,${bytesToBase64(iconBytes)}`;
      } catch {
        // Icon preview is optional; ignore decode failure
      }
    }
  }

  const warningZhParts: string[] = [];
  const warningEnParts: string[] = [];
  if (compat.status === "incompatible") {
    warningZhParts.push(`相容性警告：fabric.mod.json 宣告需要 Minecraft「${compat.raw}」，可能不相容本服 MC 1.19.4。`);
    warningEnParts.push(`Compatibility warning: fabric.mod.json declares Minecraft "${compat.raw}", which may not match MC 1.19.4.`);
  } else if (compat.status === "unknown") {
    warningZhParts.push("fabric.mod.json 未明確宣告 Minecraft 版本需求，請自行確認適用於 MC 1.19.4 Fabric。");
    warningEnParts.push("fabric.mod.json does not specify a Minecraft version constraint; please confirm MC 1.19.4 Fabric support.");
  }
  if (conflicts.length > 0) {
    warningZhParts.push(`宣告衝突／不相容模組（breaks/conflicts）：${conflicts.slice(0, 6).join(", ")}。`);
    warningEnParts.push(`Declares breaks/conflicts with: ${conflicts.slice(0, 6).join(", ")}.`);
  }

  return {
    ok: true,
    kind: "mod",
    fileName,
    fileSize: file.size,
    exceedsDirectLimit: file.size > MAX_DIRECT_UPLOAD_BYTES,
    modId,
    name,
    version,
    description,
    environment,
    iconDataUrl,
    mcDependsRaw: compat.raw,
    mc1194Compat: compat.status,
    dependsKeys,
    conflicts,
    modMenuBadges,
    suggestedCategoryId,
    warningZh: warningZhParts.length > 0 ? warningZhParts.join(" ") : undefined,
    warningEn: warningEnParts.length > 0 ? warningEnParts.join(" ") : undefined
  };
}

/**
 * Inspects a Minecraft .zip resource pack using File.slice() without loading the whole archive into memory.
 */
export async function inspectResourcePackZip(
  file: Blob,
  explicitName?: string
): Promise<ResourcePackZipInspectResult> {
  const fileName = explicitName || ("name" in file && typeof (file as File).name === "string" ? (file as File).name : "resourcepack.zip");
  const lower = fileName.toLowerCase();
  if (!lower.endsWith(".zip")) {
    return {
      ok: false,
      errorZh: "請選擇 .zip 格式的資源包檔案。",
      errorEn: "Please select a .zip resource pack archive."
    };
  }

  let entries: ZipEntryMeta[];
  try {
    entries = await readZipCentralDirectory(file);
  } catch {
    return {
      ok: false,
      errorZh: "此檔案不是有效的 ZIP 壓縮檔（檔頭或目錄結構損毀），已阻擋上傳。",
      errorEn: "This file is not a valid ZIP archive (corrupted header or central directory)."
    };
  }

  const mcmetaEntry = entries.find((e) => e.name === "pack.mcmeta");
  if (!mcmetaEntry) {
    const nestedMcmeta = entries.find((e) => e.name.endsWith("/pack.mcmeta"));
    return {
      ok: false,
      errorZh: nestedMcmeta
        ? "壓縮檔根目錄缺少 pack.mcmeta（偵測到包多了一層資料夾），請重新以內部檔案打包後再試。"
        : "此 .zip 根目錄缺少 pack.mcmeta，並非有效的 Minecraft 資源包，已阻擋。",
      errorEn: nestedMcmeta
        ? "pack.mcmeta is nested inside a subfolder instead of the ZIP root. Please re-zip the pack contents directly."
        : "Missing pack.mcmeta at ZIP root; not a valid Minecraft resource pack."
    };
  }

  let packObj: Record<string, unknown>;
  try {
    const rawBytes = await extractZipEntryBytes(file, mcmetaEntry, 1024 * 1024);
    const jsonText = UTF8_DECODER.decode(rawBytes).replace(/^\uFEFF/, "");
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || !parsed.pack || typeof parsed.pack !== "object") {
      throw new Error("NO_PACK_FIELD");
    }
    packObj = parsed.pack as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      errorZh: "無法解析資源包內的 pack.mcmeta（JSON 格式無效或缺少 pack 欄位），已阻擋。",
      errorEn: "Failed to parse pack.mcmeta (invalid JSON or missing pack section)."
    };
  }

  const packFormat = typeof packObj.pack_format === "number" ? packObj.pack_format : undefined;
  const isPackFormat13 = packFormat === 13;
  const description = extractMcTextComponent(packObj.description);

  let iconDataUrl: string | undefined;
  const packPngEntry = entries.find((e) => e.name === "pack.png");
  if (packPngEntry && packPngEntry.uncompressedSize <= 1024 * 1024) {
    try {
      const iconBytes = await extractZipEntryBytes(file, packPngEntry, 1024 * 1024);
      const mime = guessImageMime("pack.png", iconBytes);
      iconDataUrl = `data:${mime};base64,${bytesToBase64(iconBytes)}`;
    } catch {
      // Optional thumbnail
    }
  }

  // Detect MTR custom resources via File.slice() to pre-fill suggested category
  const mtrResEntry = entries.find((e) => e.name.toLowerCase() === "assets/mtr/mtr_custom_resources.json");
  let mtrResourceKeys: string[] = [];
  if (mtrResEntry && mtrResEntry.uncompressedSize <= 2 * 1024 * 1024) {
    try {
      const mtrBytes = await extractZipEntryBytes(file, mtrResEntry, 2 * 1024 * 1024);
      const mtrJson = JSON.parse(UTF8_DECODER.decode(mtrBytes).replace(/^\uFEFF/, ""));
      if (mtrJson && typeof mtrJson === "object" && !Array.isArray(mtrJson)) {
        const knownKeys = ["vehicles", "custom_trains", "signs", "rails", "objects", "lifts"];
        mtrResourceKeys = Object.keys(mtrJson).filter((k) => {
          const val = (mtrJson as Record<string, unknown>)[k];
          if (!knownKeys.includes(k.toLowerCase())) return false;
          if (Array.isArray(val)) return val.length > 0;
          if (val && typeof val === "object") return Object.keys(val).length > 0;
          return Boolean(val);
        });
      }
    } catch {
      // Optional category hint; ignore malformed JSON
    }
  }

  const packName = cleanFileStem(fileName);
  const suggestedCategoryId = suggestResourcePackCategoryId({
    mtrResourceKeys,
    name: packName
  });

  let warningZh: string | undefined;
  let warningEn: string | undefined;
  if (!isPackFormat13) {
    warningZh = `相容提示：pack_format 為 ${packFormat ?? "未知"}（MC 1.19.4 標準為 13），遊戲中仍通常可載入，你可照常繼續。`;
    warningEn = `Compatibility notice: pack_format is ${packFormat ?? "unknown"} (MC 1.19.4 standard is 13). You may still proceed.`;
  }

  return {
    ok: true,
    kind: "resourcepack",
    fileName,
    fileSize: file.size,
    exceedsDirectLimit: file.size > MAX_DIRECT_UPLOAD_BYTES,
    name: packName,
    description,
    packFormat,
    isPackFormat13,
    mtrResourceKeys,
    suggestedCategoryId,
    iconDataUrl,
    warningZh,
    warningEn
  };
}
