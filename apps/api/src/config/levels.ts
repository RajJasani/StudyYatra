import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LevelCurveSchema, type LevelCurve } from "@studyyatra/shared";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG_PATH = path.resolve(HERE, "../../config/levels.json");

export function loadLevelCurve(
  rawJsonOverride?: string,
  configPath = DEFAULT_CONFIG_PATH,
): LevelCurve {
  const rawContent =
    rawJsonOverride && rawJsonOverride.trim().length > 0
      ? rawJsonOverride
      : fs.readFileSync(configPath, "utf8");

  const parsedJson: unknown = JSON.parse(rawContent);
  return LevelCurveSchema.parse(parsedJson);
}
