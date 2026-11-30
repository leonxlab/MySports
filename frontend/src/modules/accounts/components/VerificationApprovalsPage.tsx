"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, FeedShell, PostCard, RightPanel, Skeleton } from "@/components/feed";
import { accountsApi, type VerificationRequest } from "../api";
import { useMe } from "./SessionProvider";
import styles from "@/components/feed/FeedPage.module.css";

export function VerificationApprovalsPage() {
  const { me, isLoading } = useMe();
  const [requests, setRequests] = useState<VerificationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const result = await accountsApi.listVerificationRequests({ status: "pending", limit: 100 });
    setRequests(result);
  }, []);

  useEffect(() => {
    if (isLoading || !me?.roles.includes("admin")) return;
    let active = true;
    setLoading(true);
    setError(null);
    accountsApi
      .listVerificationRequests({ status: "pending", limit: 100 })
      .then((result) => {
        if (active) setRequests(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Pengajuan verifikasi gagal dimuat.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isLoading, me]);

  async function review(request: VerificationRequest, status: "approved" | "rejected") {
    if (savingId) return;
    const rejectionReason =
      status === "rejected" ? window.prompt("Alasan penolakan (opsional):") : null;
    if (status === "rejected" && rejectionReason === null) return;
    setSavingId(request.id);
    setError(null);
    try {
      await accountsApi.reviewVerificationRequest(request.id, {
        status,
        rejection_reason: rejectionReason?.trim() || null,
      });
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pengajuan gagal diproses.");
    } finally {
      setSavingId(null);
    }
  }

  const header = (
    <div className={styles.headerInner}>
      <h1 className={styles.pageTitle}>Pengajuan verifikasi</h1>
    </div>
  );
  const rightPanel = (
    <RightPanel title="Verifikasi profil">
      <p className={styles.muted}>
        Tinjau alasan dan bukti yang dibagikan pemohon. Jangan meminta dokumen identitas sensitif
        melalui halaman ini.
      </p>
    </RightPanel>
  );

  if (isLoading)
    return (
      <FeedShell activeNav="admin" header={header} rightPanel={rightPanel}>
        <p role="status">Memeriksa akses admin...</p>
      </FeedShell>
    );
  if (!me?.roles.includes("admin"))
    return (
      <FeedShell activeNav="admin" header={header} rightPanel={rightPanel}>
        <p className={styles.inlineMessage} role="alert">
          Halaman ini hanya untuk admin.
        </p>
      </FeedShell>
    );

  return (
    <FeedShell activeNav="admin" header={header} rightPanel={rightPanel}>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <Skeleton rows={3} /> : null}
      {!loading && requests.length === 0 ? (
        <EmptyState title="Tidak ada pengajuan verifikasi yang menunggu" />
      ) : null}
      {requests.map((request) => (
        <PostCard
          authorName={request.applicant?.display_name ?? "Pengguna"}
          body={request.note}
          key={request.id}
          time={new Date(request.created_at).toLocaleString("id-ID")}
          title="Permintaan tanda verifikasi"
        >
          {request.proof_url ? (
            <p>
              <a href={request.proof_url} rel="noreferrer" target="_blank">
                Buka bukti publik
              </a>
            </p>
          ) : null}
          <div className={styles.cardActions}>
            <button
              disabled={savingId === request.id}
              onClick={() => void review(request, "approved")}
              type="button"
            >
              Setujui
            </button>
            <button
              className={styles.secondaryAction}
              disabled={savingId === request.id}
              onClick={() => void review(request, "rejected")}
              type="button"
            >
              Tolak
            </button>
          </div>
        </PostCard>
      ))}
    </FeedShell>
  );
}
