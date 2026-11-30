import { defineModule } from "../../core/module";
import { routes } from "./routes";

export default defineModule({ name: "notifications", phase: 1, register: routes });

export { createNotificationsService as createNotificationsApi } from "./service";
export type { NotificationsService as NotificationsApi } from "./service";
