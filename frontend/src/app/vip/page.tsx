import type { Metadata } from "next";
import { VipPage } from "@/modules/vip";

export const metadata: Metadata = {
  title: "Peluit VIP (Segera hadir)",
  description: "Langganan VIP Peluit: highlight otomatis, statistik lanjutan, dan badge VIP.",
};

export default function Page() {
  return <VipPage />;
}
