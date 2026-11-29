import { cors } from "hono/cors";
import { ZodError } from "zod";
import { registerAuth } from "./core/auth";
import type { AppContext } from "./core/context";
import { AppError } from "./core/errors";
import { createWorkerRouter, HonoApiApp } from "./core/worker-app";
import { modules } from "./modules";

export async function buildApp(ctx: AppContext) {
  const app = new HonoApiApp();
  const allowedOrigins = [
    ...ctx.env.CORS_ORIGINS.split(",").map((origin) => origin.trim()),
    "https://peluit.leonxlab.com",
  ];

  app.use(
    "*",
    cors({
      origin: [...new Set(allowedOrigins)],
      allowHeaders: ["Authorization", "Content-Type", "x-service-key"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  app.onError((error, context) => {
    if (error instanceof AppError) {
      return new Response(JSON.stringify({ error: { code: error.code, message: error.message } }), {
        status: error.status,
        headers: { "content-type": "application/json; charset=UTF-8" },
      });
    }
    if (error instanceof ZodError) {
      return context.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Input tidak valid",
            details: error.issues,
          },
        },
        400,
      );
    }
    if (error instanceof SyntaxError) {
      return context.json(
        { error: { code: "INVALID_JSON", message: "Body bukan JSON yang valid" } },
        400,
      );
    }
    console.error(error);
    return context.json({ error: { code: "INTERNAL", message: "Terjadi kesalahan server" } }, 500);
  });

  app.notFound((context) =>
    context.json({ error: { code: "NOT_FOUND", message: "Not Found" } }, 404),
  );

  const router = createWorkerRouter(app, ctx);
  app.moduleRoutes = router;
  registerAuth(router);

  router.get("/health", async () => ({ status: "ok" }));
  router.get("/healthz", { preHandler: router.requireServiceKey }, async () => ({
    status: "ok",
    service: "backend",
    app: "peluit",
  }));

  for (const module of modules) {
    await router.register(module.register, { prefix: `/api/v1/${module.name}` });
  }

  return app;
}
