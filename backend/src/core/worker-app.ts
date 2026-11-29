import { Hono, type Context } from "hono";
import type { AppContext } from "./context";
import type { AuthUser, Role } from "./roles";

export type WorkerHeaders = Record<string, string | undefined> & {
  authorization?: string;
  "x-forwarded-for"?: string;
  "x-service-key"?: string;
};

export interface WorkerRequest<Params extends object = Record<string, string>> {
  body: unknown;
  headers: WorkerHeaders;
  ip?: string;
  log: { error(...values: unknown[]): void };
  method: string;
  params: Params;
  query: Record<string, unknown>;
  raw: Request;
  url: string;
  user?: AuthUser;
  adminBypass?: boolean;
}

export interface WorkerReply {
  readonly sent: boolean;
  statusCode: number;
  code(statusCode: number): this;
  send(body?: unknown): this;
}

export interface RouteGeneric {
  Params?: object;
  Querystring?: object;
}

type ParamsOf<Generic extends RouteGeneric> = Generic extends {
  Params: infer Params extends object;
}
  ? Params
  : Record<string, string>;

export type WorkerPreHandler = (request: WorkerRequest, reply: WorkerReply) => void | Promise<void>;

export type WorkerRouteHandler<Generic extends RouteGeneric = RouteGeneric> = (
  request: WorkerRequest<ParamsOf<Generic>>,
  reply: WorkerReply,
) => unknown | Promise<unknown>;

export interface WorkerRouteOptions<Generic extends RouteGeneric = RouteGeneric> {
  preHandler?: WorkerPreHandler | WorkerPreHandler[];
  websocket?: boolean;
}

type BodyParserCallback = (
  request: WorkerRequest,
  body: string,
  done: (error: Error | null, parsedBody?: unknown) => void,
) => void;

export interface WorkerApp {
  readonly ctx: AppContext;
  requireRole: (...roles: Role[]) => WorkerPreHandler;
  requireServiceKey: WorkerPreHandler;
  registerLiveRoute(path: string, handler: WorkerRouteHandler): void;
  addContentTypeParser(
    contentType: string,
    options: { parseAs: "string" },
    parser: BodyParserCallback,
  ): void;
  addHook(
    hook: "onResponse",
    handler: (request: WorkerRequest, reply: WorkerReply) => void | Promise<void>,
  ): void;
  get<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  get<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    options: WorkerRouteOptions<Generic>,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  post<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  post<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    options: WorkerRouteOptions<Generic>,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  put<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  put<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    options: WorkerRouteOptions<Generic>,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  patch<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  patch<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    options: WorkerRouteOptions<Generic>,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  delete<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  delete<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    options: WorkerRouteOptions<Generic>,
    handler: WorkerRouteHandler<Generic>,
  ): void;
  register(
    plugin: (app: WorkerApp) => Promise<void> | void,
    options: { prefix: string },
  ): Promise<void>;
}

interface RouteDefinition {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  options: WorkerRouteOptions;
  handler: WorkerRouteHandler;
}

interface BodyParserDefinition {
  parser: BodyParserCallback;
}

class WorkerReplyImpl implements WorkerReply {
  statusCode = 200;
  private body: unknown;
  private hasSent = false;

  get sent() {
    return this.hasSent;
  }

  code(statusCode: number) {
    this.statusCode = statusCode;
    return this;
  }

  send(body?: unknown) {
    this.body = body;
    this.hasSent = true;
    return this;
  }

  get payload() {
    return this.body;
  }
}

function joinPath(prefix: string, path: string) {
  const segments = `${prefix}/${path}`.split("/").filter(Boolean);
  return `/${segments.join("/")}`;
}

function queryValues(url: URL) {
  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of url.searchParams) {
    const current = values[key];
    if (current === undefined) values[key] = value;
    else if (Array.isArray(current)) current.push(value);
    else values[key] = [current, value];
  }
  return values;
}

class WorkerRouter implements WorkerApp {
  readonly ctx: AppContext;
  requireRole: WorkerApp["requireRole"] = () => {
    throw new Error("registerAuth has not initialized role authorization");
  };
  requireServiceKey: WorkerPreHandler = async () => {
    throw new Error("registerAuth has not initialized service authorization");
  };
  private readonly root: Hono;
  private readonly prefix: string;
  private readonly hooks: Array<
    (request: WorkerRequest, reply: WorkerReply) => void | Promise<void>
  >;
  private readonly parsers: Map<string, BodyParserDefinition>;

  constructor(
    root: Hono,
    ctx: AppContext,
    prefix = "",
    hooks: WorkerRouter["hooks"] = [],
    parsers: WorkerRouter["parsers"] = new Map(),
  ) {
    this.root = root;
    this.ctx = ctx;
    this.prefix = prefix;
    this.hooks = hooks;
    this.parsers = parsers;
  }

  addContentTypeParser(
    contentType: string,
    _options: { parseAs: "string" },
    parser: BodyParserCallback,
  ) {
    this.parsers.set(contentType.toLowerCase(), { parser });
  }

  addHook(
    _hook: "onResponse",
    handler: (request: WorkerRequest, reply: WorkerReply) => void | Promise<void>,
  ) {
    this.hooks.push(handler);
  }

  registerLiveRoute(path: string, handler: WorkerRouteHandler) {
    this.addRoute("GET", path, handler);
  }

  get<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    optionsOrHandler: WorkerRouteOptions<Generic> | WorkerRouteHandler<Generic>,
    handler?: WorkerRouteHandler<Generic>,
  ) {
    this.addRoute("GET", path, optionsOrHandler, handler);
  }

  post<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    optionsOrHandler: WorkerRouteOptions<Generic> | WorkerRouteHandler<Generic>,
    handler?: WorkerRouteHandler<Generic>,
  ) {
    this.addRoute("POST", path, optionsOrHandler, handler);
  }

  put<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    optionsOrHandler: WorkerRouteOptions<Generic> | WorkerRouteHandler<Generic>,
    handler?: WorkerRouteHandler<Generic>,
  ) {
    this.addRoute("PUT", path, optionsOrHandler, handler);
  }

  patch<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    optionsOrHandler: WorkerRouteOptions<Generic> | WorkerRouteHandler<Generic>,
    handler?: WorkerRouteHandler<Generic>,
  ) {
    this.addRoute("PATCH", path, optionsOrHandler, handler);
  }

  delete<Generic extends RouteGeneric = RouteGeneric>(
    path: string,
    optionsOrHandler: WorkerRouteOptions<Generic> | WorkerRouteHandler<Generic>,
    handler?: WorkerRouteHandler<Generic>,
  ) {
    this.addRoute("DELETE", path, optionsOrHandler, handler);
  }

  async register(plugin: (app: WorkerApp) => Promise<void> | void, options: { prefix: string }) {
    const child = new WorkerRouter(
      this.root,
      this.ctx,
      joinPath(this.prefix, options.prefix),
      this.hooks,
      this.parsers,
    );
    child.requireRole = this.requireRole;
    child.requireServiceKey = this.requireServiceKey;
    await plugin(child);
  }

  private addRoute<Generic extends RouteGeneric>(
    method: RouteDefinition["method"],
    path: string,
    optionsOrHandler: WorkerRouteOptions<Generic> | WorkerRouteHandler<Generic>,
    handler?: WorkerRouteHandler<Generic>,
  ) {
    const options = typeof optionsOrHandler === "function" ? {} : optionsOrHandler;
    const routeHandler = typeof optionsOrHandler === "function" ? optionsOrHandler : handler;
    if (!routeHandler) throw new Error(`Missing handler for ${method} ${path}`);

    const route: RouteDefinition = {
      method,
      path: joinPath(this.prefix, path),
      options,
      handler: routeHandler as WorkerRouteHandler,
    };

    this.root.on(route.method, route.path, async (context) => this.dispatch(context, route));
  }

  private async dispatch(context: Context, route: RouteDefinition) {
    const url = new URL(context.req.url);
    const rawHeaders = Object.fromEntries(context.req.raw.headers.entries()) as WorkerHeaders;
    const request: WorkerRequest = {
      body: await this.parseBody(context, url, rawHeaders),
      headers: rawHeaders,
      ip: rawHeaders["cf-connecting-ip"] ?? rawHeaders["x-forwarded-for"]?.split(",")[0]?.trim(),
      log: { error: (...values) => console.error(...values) },
      method: route.method,
      params: context.req.param(),
      query: queryValues(url),
      raw: context.req.raw,
      url: `${url.pathname}${url.search}`,
    };
    const reply = new WorkerReplyImpl();

    try {
      const preHandlers = route.options.preHandler
        ? Array.isArray(route.options.preHandler)
          ? route.options.preHandler
          : [route.options.preHandler]
        : [];
      for (const preHandler of preHandlers) {
        await preHandler(request, reply);
        if (reply.sent) break;
      }

      const result = reply.sent ? reply.payload : await route.handler(request, reply);
      if (!reply.sent) reply.send(result);

      for (const hook of this.hooks) await hook(request, reply);

      if (reply.statusCode === 204 || reply.statusCode === 304) {
        return new Response(null, { status: reply.statusCode });
      }
      if (reply.payload instanceof Response) return reply.payload;
      return new Response(JSON.stringify(reply.payload ?? null), {
        status: reply.statusCode,
        headers: { "content-type": "application/json; charset=UTF-8" },
      });
    } catch (error) {
      throw error;
    }
  }

  private async parseBody(context: Context, url: URL, headers: WorkerHeaders): Promise<unknown> {
    if (context.req.method === "GET" || context.req.method === "HEAD") return undefined;
    const text = await context.req.text();
    if (text === "") return {};

    const contentType = (headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    const parser = this.parsers.get(contentType)?.parser;
    if (parser) {
      const request: WorkerRequest = {
        body: undefined,
        headers,
        ip: headers["cf-connecting-ip"] ?? headers["x-forwarded-for"]?.split(",")[0]?.trim(),
        log: { error: (...values) => console.error(...values) },
        method: context.req.method,
        params: context.req.param(),
        query: queryValues(url),
        raw: context.req.raw,
        url: `${url.pathname}${url.search}`,
      };
      return new Promise((resolve, reject) => {
        parser(request, text, (error, body) => (error ? reject(error) : resolve(body)));
      });
    }

    if (contentType === "application/json") {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new SyntaxError("Body bukan JSON yang valid");
      }
    }
    return text;
  }
}

export class HonoApiApp extends Hono {
  moduleRoutes!: WorkerApp;

  async ready() {}

  async close() {}

  async inject(options: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    payload?: unknown;
  }) {
    const headers = new Headers(options.headers);
    let body: string | undefined;
    if (options.payload !== undefined) {
      if (typeof options.payload === "string") body = options.payload;
      else {
        body = JSON.stringify(options.payload);
        if (!headers.has("content-type")) headers.set("content-type", "application/json");
      }
    }

    const response = await this.request(options.url, {
      method: options.method,
      headers,
      body,
    });
    const payload = await response.text();
    return {
      statusCode: response.status,
      headers: response.headers,
      payload,
      json: () => (payload ? JSON.parse(payload) : null),
    };
  }
}

export function createWorkerRouter(app: Hono, ctx: AppContext) {
  return new WorkerRouter(app, ctx);
}
