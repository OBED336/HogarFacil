const { randomUUID } = require("node:crypto");
const demo = process.env.LOCAL_DEMO === "1";
const provider = demo ? "sqlite" : (process.env.DB_PROVIDER || "mysql").toLowerCase();
const pgPlaceholders = (sql) => {
  let index = 0;
  return sql.replace(/\?/g, () => "$" + (++index));
};
let run, rows;
if (demo) {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.env.DEMO_DB || "demo.sqlite");
  rows = async (sql, args = []) => db.prepare(sql).all(...args);
  run = async (sql, args = []) => db.prepare(sql).run(...args);
} else if (provider === "postgres" || provider === "sqlconnect") {
  if (!process.env.DATABASE_URL)
    throw Error("Configura DATABASE_URL para PostgreSQL de Firebase SQL Connect");
  const { Pool, types } = require("pg");
  types.setTypeParser(20, (value) => Number(value));
  const db = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined,
  });
  rows = async (sql, args = []) => (await db.query(pgPlaceholders(sql), args)).rows;
  run = async (sql, args = []) => {
    const ignoreDuplicate = /^INSERT IGNORE\b/i.test(sql);
    let statement = pgPlaceholders(sql.replace(/^INSERT IGNORE\b/i, "INSERT"));
    if (ignoreDuplicate)
      statement += " ON CONFLICT DO NOTHING";
    return db.query(statement, args);
  };
} else {
  const db = require("mysql2/promise").createPool(process.env.DATABASE_URL);
  rows = async (sql, args = []) => (await db.execute(sql, args))[0];
  run = rows;
}
const plans = [
  [
    "basico",
    "Básico",
    149,
    3,
    "Publica hasta tres viviendas y recibe consultas.",
  ],
  [
    "profesional",
    "Profesional",
    349,
    12,
    "Amplía tu catálogo a doce viviendas y consulta visitas e interesados.",
  ],
  [
    "inmobiliarias",
    "Para inmobiliarias",
    649,
    30,
    "Gestiona treinta anuncios y da seguimiento a los contactos de tu agencia.",
  ],
];
async function init() {
  const definitions = {
    users:
      "id VARCHAR(40) PRIMARY KEY, email VARCHAR(190) UNIQUE, name VARCHAR(100), hash VARCHAR(100), role VARCHAR(20), plan VARCHAR(32), expires BIGINT DEFAULT 0",
    products:
      "id VARCHAR(32) PRIMARY KEY, name VARCHAR(90), price INT, capacity INT, detail VARCHAR(255)",
    homes:
      "id VARCHAR(40) PRIMARY KEY, owner VARCHAR(40), title VARCHAR(120), zone VARCHAR(100), kind VARCHAR(30), operation VARCHAR(12), price BIGINT, rooms INT, photo VARCHAR(120), available INT, visits INT DEFAULT 0",
    leads:
      "id VARCHAR(40) PRIMARY KEY, home VARCHAR(40), citizen VARCHAR(40), message VARCHAR(500), state VARCHAR(30)",
    orders:
      "id VARCHAR(64) PRIMARY KEY, agency VARCHAR(40), product VARCHAR(32), price INT, state VARCHAR(20), expires BIGINT",
  };
  // CREATE TABLE IF NOT EXISTS es válido en MySQL, SQLite y PostgreSQL.
  // Si SQL Connect ya creó las tablas, la instrucción no las modifica.
  for (const [t, def] of Object.entries(definitions))
      await run("CREATE TABLE IF NOT EXISTS " + t + " (" + def + ")");
  const insert = demo ? "INSERT OR IGNORE" : "INSERT IGNORE";
  for (const item of plans)
    await run(
      insert + " INTO products (id,name,price,capacity,detail) VALUES (?,?,?,?,?)",
      item,
    );
  for (const home of [
    [
      "mision",
      "Casa con patio",
      "Las Misiones",
      "Casa",
      "Venta",
      2150000,
      3,
      "casa1",
    ],
    [
      "alamos",
      "Casa de dos habitaciones",
      "Álamos",
      "Casa",
      "Renta",
      9800,
      2,
      "casa2",
    ],
    [
      "centro",
      "Departamento luminoso",
      "Centro",
      "Departamento",
      "Renta",
      7500,
      1,
      "portada",
    ],
  ])
    await run(
      insert +
        " INTO homes (id,owner,title,zone,kind,operation,price,rooms,photo,available) VALUES (?,'piloto',?,?,?,?,?,?,?,1)",
      home,
    );
}
module.exports = { init, rows, run, id: randomUUID };
