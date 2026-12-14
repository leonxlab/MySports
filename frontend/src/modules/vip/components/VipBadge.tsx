import styles from "./Vip.module.css";

export function VipBadge({ isVip }: { isVip: boolean }) {
  if (!isVip) return null;
  return (
    <span aria-label="Status VIP" className={styles.badge} role="img" title="VIP">
      VIP
    </span>
  );
}
