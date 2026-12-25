/**
 * Packwiz `.pw.toml` `[option]` block builder and updater.
 * Ensures standard TOML output for `unsup` optional prompt:
 *
 * [option]
 * optional = true
 * default = true | false
 * description = "..."
 */

export interface PwOptionInput {
  optional: boolean;
  default?: boolean;
  description?: string;
}

export function escapeTomlBasicString(raw: string): string {
  const clean = String(raw || "")
    .replace(/\r\n/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 200);
  return JSON.stringify(clean);
}

export function buildPwOptionBlock(opts: { default?: boolean; description?: string }): string {
  const defaultVal = opts.default !== false;
  const lines = ["[option]", "optional = true", `default = ${defaultVal ? "true" : "false"}`];
  const descClean = String(opts.description || "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 200);
  if (descClean) {
    lines.push(`description = ${escapeTomlBasicString(descClean)}`);
  }
  return lines.join("\n");
}

export function applyPwOptionToToml(tomlContent: string, opts: PwOptionInput): string {
  // Remove any existing [option] table cleanly (until the next [table] header or EOF)
  const stripped = tomlContent.replace(/(?:^|\r?\n)\[option\]\r?\n[\s\S]*?(?=\r?\n\[[^\]]+\]|$)/g, "").trimEnd();
  if (!opts.optional) {
    return `${stripped}\n`;
  }
  const block = buildPwOptionBlock({
    default: opts.default,
    description: opts.description
  });
  return `${stripped}\n\n${block}\n`;
}
