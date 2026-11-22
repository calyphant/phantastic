import type { Component } from "svelte";
import AiVisual from "./AiVisual.svelte";
import BackupsVisual from "./BackupsVisual.svelte";
import ConnectionsVisual from "./ConnectionsVisual.svelte";
import MigrationsVisual from "./MigrationsVisual.svelte";
import MonitoringVisual from "./MonitoringVisual.svelte";
import QueryVisual from "./QueryVisual.svelte";
import SchemaVisual from "./SchemaVisual.svelte";
import SecurityVisual from "./SecurityVisual.svelte";
import TablesVisual from "./TablesVisual.svelte";

/** Each product page's own illustration, by domain id. A spec checks every domain has one. */
export const VISUALS: Record<string, Component> = {
  schema: SchemaVisual,
  tables: TablesVisual,
  migrations: MigrationsVisual,
  monitoring: MonitoringVisual,
  ai: AiVisual,
  query: QueryVisual,
  backups: BackupsVisual,
  connections: ConnectionsVisual,
  security: SecurityVisual,
};
