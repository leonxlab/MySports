import type { WorkerApp } from "../../core/worker-app";
import { defineModule } from "../../core/module";
import { registerOtpRoutes } from "./service";

export default defineModule({ name: "auth-otp", phase: 1, register: registerOtpRoutes });
