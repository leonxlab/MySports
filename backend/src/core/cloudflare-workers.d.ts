declare module "cloudflare:workers" {
  interface RealtimeDurableObjectState {
    acceptWebSocket(socket: WebSocket): void;
    getWebSockets(): WebSocket[];
  }

  export abstract class DurableObject<Env = unknown> {
    protected readonly ctx: RealtimeDurableObjectState;
    protected readonly env: Env;
    constructor(ctx: RealtimeDurableObjectState, env: Env);
  }
}
