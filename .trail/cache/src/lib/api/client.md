# src/lib/api/client.ts

- ApiClientOptions · interface · L8-L23 — interface ApiClientOptions
- ApiClient · class · L25-L118 — class ApiClient
- constructor · method · L32-L38 — constructor(options: ApiClientOptions = {})
- accessToken · method · L40-L42 — accessToken(): string | null | undefined
- request · method · L44-L90 — async request<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>>
- isAuthenticatedRequest · method · L92-L95 — private isAuthenticatedRequest(options: RequestOptions): boolean
- url · method · L97-L100 — url(path: string): string
- headers · method · L102-L117 — private headers(options: RequestOptions): Headers
- normalizeVersionedBaseUrl · function · L120-L125 — function normalizeVersionedBaseUrl(baseUrl: string): string
- readJson · function · L127-L132 — async function readJson(response: Response): Promise<unknown>
- responseMeta · function · L134-L140 — function responseMeta(response: Response): ResponseMeta
- serializeRequestBody · function · L142-L146 — function serializeRequestBody(body: unknown): BodyInit | undefined
- shouldSerializeAsJson · function · L148-L150 — function shouldSerializeAsJson(body: unknown): boolean
- isRawRequestBody · function · L152-L162 — function isRawRequestBody(body: unknown): body is BodyInit
