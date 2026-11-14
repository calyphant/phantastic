# src/lib/components/migrations/series-tree/lane-navigation.ts

- NavDirection · type · L14-L14 — type NavDirection = "prev-in-lane" | "next-in-lane" | "prev-lane" | "next-lane";
- resolveArrowKey · function · L16-L43 — function resolveArrowKey(key: string, orientation: Orientation): NavDirection | null
- LaneIndex · interface · L45-L52 — interface LaneIndex
- indexLanes · function · L54-L77 — function indexLanes(tree: PositionedTree): LaneIndex
- canonicalDepth · function · L84-L88 — function canonicalDepth(node: PositionedMigrationNode): number
- stepFrom · function · L90-L117 — function stepFrom( fromMigrationId: string, direction: NavDirection, index: LaneIndex ): string | null
- firstFocusable · function · L119-L125 — function firstFocusable(index: LaneIndex): string | null
- firstInLane · function · L127-L130 — function firstInLane(seriesId: string, index: LaneIndex): string | null
- lastInLane · function · L132-L135 — function lastInLane(seriesId: string, index: LaneIndex): string | null
