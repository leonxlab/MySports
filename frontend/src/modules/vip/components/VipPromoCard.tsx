import Link from "next/link";
import { CrownIcon } from "./VipPage";
import styles from "./Vip.module.css";

export function VipPromoCard() {
  return (
    <section aria-label="Peluit VIP" className={styles.promo}>
      <strong>
        <CrownIcon /> Peluit VIP
      </strong>
      <p>Highlight otomatis dan statistik lanjutan untuk permainanmu. Segera hadir.</p>
      <Link href="/vip">Lihat VIP</Link>
    </section>
  );
}
