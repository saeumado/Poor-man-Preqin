import fs from "node:fs";
import path from "node:path";

import { DuckDBInstance } from "@duckdb/node-api";

const dbPath = path.join(process.cwd(), "data", "processed", "preqin.duckdb");

export async function queryRows<T extends Record<string, unknown>>(
  sql: string,
  values?: Record<string, unknown>,
) {
  if (!fs.existsSync(dbPath)) {
    throw new Error(
      "Processed DuckDB database not found. Run `npm run data:build` first.",
    );
  }

  const instance = await DuckDBInstance.fromCache(dbPath);
  const connection = await instance.connect();

  try {
    const result = await connection.run(sql, values as never);
    return (await result.getRowObjectsJson()) as T[];
  } finally {
    connection.closeSync();
  }
}
