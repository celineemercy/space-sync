type LogFields = Record<string, string | number | boolean>;
type LogLevel = "info" | "warn" | "error";

export function logRuntime(
  level: LogLevel,
  event: string,
  fields: LogFields = {},
) {
  if (!__DEV__) return;
  const entry = JSON.stringify({ event, ...fields });
  if (level === "error") console.error(`[space-sync] ${entry}`);
  else if (level === "warn") console.warn(`[space-sync] ${entry}`);
  else console.info(`[space-sync] ${entry}`);
}
