import { defineModule } from "../../core/module";
import { routes } from "./routes";

export default defineModule({ name: "realtime", phase: 1, register: routes });

// Satu-satunya pintu untuk modul lain (rules.md bagian 3). Panggil: createRealtimeApi(app.ctx)
export { createRealtimeService as createRealtimeApi } from "./service";
export type { RealtimeTicketsService as RealtimeApi } from "./service";
