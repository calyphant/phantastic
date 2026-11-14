# src/lib/components/migrations/series-tree/lane-layout.test.ts

- laneOf · function · L12-L29 — function laneOf( seriesId: string, laneIndex: number, migrations: SeriesLaneVM["migrations"] ): SeriesLaneVM
- migrationOf · function · L31-L51 — function migrationOf( id: string, seriesId: string, laneOrder: number, parentMigrationId: string | null = null )
- vmOf · function · L53-L73 — function vmOf( lanes: SeriesLaneVM[], chain: ChainEdge[] = [], fork: ForkEdge[] = [], merge: MergeArc[] = [], conflict: ConflictEdgeVM[] = [] ): SeriesTreeViewModel
