import styles from "./Vip.module.css";

export function GenerateHighlightButton() {
  return (
    <button
      aria-disabled="true"
      aria-label="Generate Highlight, fitur VIP, Coming soon"
      className={styles.highlightButton}
      disabled
      title="Fitur VIP, segera hadir"
      type="button"
    >
      Generate Highlight <span className={styles.soonTag}>VIP · Segera</span>
    </button>
  );
}
