"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FeedShell, RightPanel } from "@/components/feed";
import styles from "@/components/feed/FeedPage.module.css";
import { useMe } from "@/modules/accounts/components/SessionProvider";
import { equipmentApi } from "../api";
import type { EquipmentKind } from "../types";

const sports = [
  { value: "badminton", label: "Badminton" },
  { value: "basketball", label: "Basket" },
  { value: "futsal", label: "Futsal" },
  { value: "tennis", label: "Tennis" },
  { value: "padel", label: "Padel" },
];

export function EquipmentForm() {
  const { user } = useMe();
  const router = useRouter();
  const [kind, setKind] = useState<EquipmentKind>("offer");
  const [sport, setSport] = useState("badminton");
  const [itemName, setItemName] = useState("");
  const [condition, setCondition] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [period, setPeriod] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(0);
  const [deposit, setDeposit] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || saving) return;
    setSaving(true);
    setError(null);
    try {
      await equipmentApi.createEquipment({
        kind,
        sport: sport || null,
        name: itemName,
        condition,
        quantity,
        period,
        location,
        price_per_day: kind === "offer" ? price : 0,
        deposit: kind === "offer" ? deposit : 0,
        description: description || null,
      });
      router.push("/equipment");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Postingan alat gagal disimpan.");
    } finally {
      setSaving(false);
    }
  }

  const header = (
    <div className={styles.headerInner}>
      <Link className={styles.inlineMessage} href="/equipment">
        ← Kembali ke peminjaman alat
      </Link>
      <h1 className={styles.pageTitle}>{kind === "offer" ? "Tawarkan alat" : "Cari pinjaman"}</h1>
    </div>
  );
  const rightPanel = (
    <RightPanel title="Pratinjau formulir">
      <p className={styles.muted}>Penawaran dan permintaan akan tampil pada daftar alat.</p>
    </RightPanel>
  );

  return (
    <FeedShell activeNav="equipment" header={header} hideCompose rightPanel={rightPanel}>
      {!user ? (
        <div className={styles.formCard}>
          <p>Masuk untuk membuat postingan alat.</p>
          <Link className={styles.panelAction} href="/login">
            Masuk
          </Link>
        </div>
      ) : (
        <form className={styles.formCard} onSubmit={(event) => void submit(event)}>
          <label className={styles.formField}>
            Jenis postingan
            <select
              onChange={(event) => {
                setKind(event.target.value as EquipmentKind);
              }}
              value={kind}
            >
              <option value="offer">Tawarkan alat</option>
              <option value="request">Cari pinjaman</option>
            </select>
          </label>
          <label className={styles.formField}>
            Olahraga
            <select onChange={(event) => setSport(event.target.value)} value={sport}>
              {sports.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.formField}>
            Nama alat
            <input
              onChange={(event) => setItemName(event.target.value)}
              required
              value={itemName}
            />
          </label>
          <label className={styles.formField}>
            Kondisi atau preferensi kondisi
            <input
              onChange={(event) => setCondition(event.target.value)}
              required
              value={condition}
            />
          </label>
          <label className={styles.formField}>
            Jumlah
            <input
              min={1}
              onChange={(event) => setQuantity(Number(event.target.value))}
              required
              type="number"
              value={quantity}
            />
          </label>
          <label className={styles.formField}>
            Periode
            <input onChange={(event) => setPeriod(event.target.value)} required value={period} />
          </label>
          <label className={styles.formField}>
            Lokasi
            <input
              onChange={(event) => setLocation(event.target.value)}
              required
              value={location}
            />
          </label>
          <label className={styles.formField}>
            Keterangan tambahan
            <textarea
              maxLength={1000}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              value={description}
            />
          </label>
          {kind === "offer" ? (
            <>
              <label className={styles.formField}>
                Biaya (rupiah, 0 untuk gratis)
                <input
                  min={0}
                  onChange={(event) => setPrice(Number(event.target.value))}
                  type="number"
                  value={price}
                />
              </label>
              <label className={styles.formField}>
                Deposit (rupiah, 0 jika tidak ada)
                <input
                  min={0}
                  onChange={(event) => setDeposit(Number(event.target.value))}
                  type="number"
                  value={deposit}
                />
              </label>
            </>
          ) : null}
          <button disabled={saving} type="submit">
            {saving ? "Menyimpan..." : kind === "offer" ? "Tawarkan alat" : "Kirim permintaan"}
          </button>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </FeedShell>
  );
}
