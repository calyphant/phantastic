# src/lib/api/platform/system.ts

- SystemApi · class · L13-L51 — class SystemApi
- constructor · method · L14-L14 — constructor(private readonly client: ApiClient)
- getHealth · method · L16-L18 — getHealth(signal?: AbortSignal): Promise<ApiResult<SystemHealthResponse>>
- getReadiness · method · L20-L22 — getReadiness(signal?: AbortSignal): Promise<ApiResult<SystemReadinessResponse>>
- requestJson · method · L24-L41 — private async requestJson<T>( path: string, expectedStatuses: readonly number[], signal?: AbortSignal ): Promise<ApiResult<T>>
- failure · method · L43-L45 — private async failure(response: Response, meta: ResponseMeta): Promise<ApiFailure>
- url · method · L47-L50 — private url(path: string): string
- rootBaseUrl · function · L53-L57 — function rootBaseUrl(versionedBaseUrl: string): string
- responseMeta · function · L59-L65 — function responseMeta(response: Response): ResponseMeta
- readJson · function · L67-L71 — async function readJson(response: Response): Promise<unknown>
