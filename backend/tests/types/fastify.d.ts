import "fastify";
import type { AppContext } from "../../src/core/context";
import type { AuthUser, Role } from "../../src/core/roles";

declare module "fastify" {
  interface FastifyInstance {
    ctx: AppContext;
    requireRole: (...roles: Role[]) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireServiceKey: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    user?: AuthUser;
    adminBypass?: boolean;
  }
}
