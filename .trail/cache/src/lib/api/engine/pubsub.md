# src/lib/api/engine/pubsub.ts

- PubSubApi · class · L21-L150 — class PubSubApi
- constructor · method · L22-L22 — constructor(private readonly client: ApiClient)
- workspaceWebSocketUrl · method · L24-L35 — workspaceWebSocketUrl(workspaceId: string, token: string): ApiResult<string>
- openWorkspaceWebSocket · method · L37-L50 — openWorkspaceWebSocket( workspaceId: string, token: string, protocols?: string | string[], webSocketConstructor?: typeof WebSocket | null ): ApiResult<WebSocket>
- parseWebSocketMessage · method · L52-L68 — parseWebSocketMessage( data: string, expectedWorkspaceId?: string ): ApiResult<PubSubWebSocketServerMessage>
- serializePingMessage · method · L70-L79 — serializePingMessage( message: PubSubWebSocketClientMessage = { type: "ping" } ): ApiResult<string>
- classifyWebSocketClose · method · L81-L91 — classifyWebSocketClose(code: number): PubSubWebSocketCloseType
- reconnectPlan · method · L93-L113 — reconnectPlan(code: number, attempt: number): PubSubReconnectPlan
- hydrationDebounceMs · method · L115-L117 — hydrationDebounceMs(): number
- parseSseFrame · method · L119-L149 — parseSseFrame(frame: string): ApiResult<PubSubSseEvent | null>
- validateEventEnvelope · function · L152-L176 — function validateEventEnvelope( value: Record<string, unknown>, expectedWorkspaceId?: string ): ValidationResult
- validateWorkspaceIdInput · function · L180-L185 — function validateWorkspaceIdInput(workspaceId: string): ValidationResult
- validateWebSocketTokenInput · function · L187-L191 — function validateWebSocketTokenInput(token: string): ValidationResult
- mergeValidationResults · function · L193-L196 — function mergeValidationResults(...results: ValidationResult[]): ValidationResult
- validationFailure · function · L198-L208 — function validationFailure(errors: string[]): ApiFailure
- success · function · L210-L212 — function success<T>(data: T, status: number, contentType: string): ApiResult<T>
- websocketUrlFromHttpUrl · function · L214-L218 — function websocketUrlFromHttpUrl(httpUrl: string): string
- isRecord · function · L220-L222 — function isRecord(value: unknown): value is Record<string, unknown>
