import { PostgresGatewayStore } from "./store/postgres.js";

const databaseUrl = process.env.GATEWAY_DATABASE_URL;
if (!databaseUrl) throw new Error("GATEWAY_DATABASE_URL is required");
const store = new PostgresGatewayStore(databaseUrl);
try {
  await store.migrate();
  console.info("[gateway] schema ready");
} finally {
  await store.close();
}
