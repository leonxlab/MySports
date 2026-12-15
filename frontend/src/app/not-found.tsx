import Link from "next/link";
import { EmptyState } from "@/components/feed/FeedComponents";
import styles from "@/components/feed/FeedPage.module.css";
import { FeedShell } from "@/components/feed/FeedShell";

export const metadata = {
  title: "Halaman tidak ditemukan · Peluit",
};

export default function NotFound() {
  return (
    <FeedShell
      header={
        <div className={styles.headerInner}>
          <h1 className={styles.pageTitle}>Halaman tidak ditemukan</h1>
        </div>
      }
      hideCompose
    >
      <EmptyState
        action={<Link href="/">Kembali ke beranda</Link>}
        description="Tautan mungkin salah ketik, atau halamannya sudah dipindahkan."
        title="Kode 404"
      />
    </FeedShell>
  );
}
