require("dotenv").config({ quiet: true });

const provider = (process.env.DB_PROVIDER || "").toLowerCase();
const expectedDatabase = process.env.FIREBASE_SQL_DATABASE || "hogarfacil";
const requiredTables = ["users", "products", "homes", "leads", "orders"];

async function main() {
  if (process.env.LOCAL_DEMO === "1")
    throw Error("LOCAL_DEMO=1 está activo; configura LOCAL_DEMO=0 para Firebase.");
  if (!(["postgres", "sqlconnect"].includes(provider)))
    throw Error("DB_PROVIDER debe ser postgres para comprobar Firebase SQL Connect.");
  if (!process.env.DATABASE_URL)
    throw Error("Falta DATABASE_URL en el archivo .env local.");

  const { Pool } = require("pg");
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 8000,
  });

  try {
    const connection = await pool.query("SELECT current_database() AS database");
    if (connection.rows[0].database !== expectedDatabase)
      throw Error(
        `La conexión llegó a '${connection.rows[0].database}', se esperaba '${expectedDatabase}'.`,
      );

    const found = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name=ANY($1)",
      [requiredTables],
    );
    const foundTables = new Set(found.rows.map((row) => row.table_name));
    const missing = requiredTables.filter((table) => !foundTables.has(table));
    if (missing.length)
      throw Error(`Faltan tablas en public: ${missing.join(", ")}.`);

    console.log(`Conectado a Firebase SQL Connect (${expectedDatabase}).`);
    for (const table of requiredTables) {
      const result = await pool.query(
        `SELECT COUNT(*)::int AS total FROM public."${table}"`,
      );
      console.log(`${table}: ${result.rows[0].total} registros`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("No se pudo comprobar Firebase SQL Connect:", error.code || error.message);
  process.exitCode = 1;
});
