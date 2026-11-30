"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";
import { accountsApi, type GalleryItemInput } from "../api";
import { useMe } from "./SessionProvider";
import type { GalleryItem, MeProfile, Sport } from "../types";
import { VipBadge, VipSubscribeButton } from "@/modules/vip";
import { EmptyState, FeedShell, LogoutButton, RightPanel, TabBar } from "@/components/feed";
import pageStyles from "@/components/feed/FeedPage.module.css";
import profileStyles from "./ProfilePages.module.css";

const sports: { value: Sport; label: string }[] = [
  { value: "basketball", label: "Basket" },
  { value: "badminton", label: "Badminton" },
  { value: "tennis", label: "Tennis" },
  { value: "padel", label: "Padel" },
  { value: "futsal", label: "Futsal" },
];

const styles = {
  main: { margin: "0 auto", maxWidth: 760, padding: 12, color: "var(--feed-text)" } as const,
  panel: {
    background: "var(--feed-panel)",
    border: "1px solid var(--feed-border)",
    borderRadius: 12,
    marginTop: 16,
    padding: 20,
    color: "var(--feed-text)",
  } as const,
  field: { display: "grid", gap: 6, marginBottom: 14 } as const,
  input: {
    border: "1px solid var(--feed-border)",
    borderRadius: 8,
    font: "inherit",
    padding: "10px 12px",
    background: "var(--feed-bg)",
    color: "var(--feed-text)",
  } as const,
  button: {
    background: "var(--color-primary)",
    border: 0,
    borderRadius: 8,
    color: "#fff",
    cursor: "pointer",
    font: "inherit",
    padding: "10px 14px",
  } as const,
};

function ProfilePageShell({
  children,
  title = "Profil",
  backHref,
  hideCompose = false,
  rightPanel,
}: {
  children: ReactNode;
  title?: string;
  backHref?: string;
  hideCompose?: boolean;
  rightPanel?: ReactNode;
}) {
  return (
    <FeedShell
      hideCompose={hideCompose}
      header={
        <div className={pageStyles.headerInner}>
          {backHref ? (
            <Link className={pageStyles.inlineMessage} href={backHref}>
              ← Kembali ke profil
            </Link>
          ) : null}
          <h1 className={pageStyles.pageTitle}>{title}</h1>
        </div>
      }
      rightPanel={
        rightPanel ?? (
          <RightPanel title="Profil Peluit">
            <p className={pageStyles.muted}>Kelola informasi dan aktivitas olahraga kamu.</p>
          </RightPanel>
        )
      }
    >
      {children}
    </FeedShell>
  );
}

function Message({ error, info }: { error: string | null; info?: string | null }) {
  return (
    <>
      {error ? (
        <p role="alert" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      ) : null}
      {info ? <p role="status">{info}</p> : null}
    </>
  );
}

function ProfileContent({
  profile,
  editable = false,
  embedded = false,
  onNavigate,
}: {
  profile: MeProfile;
  editable?: boolean;
  embedded?: boolean;
  onNavigate?: () => void;
}) {
  const [activeTab, setActiveTab] = useState("Postingan");
  const tabs = ["Postingan", "Balasan", "Open play", "Alat"];
  const achievements = [
    {
      title: "Profil lengkap",
      description: "Foto, bio, dan pengalaman sudah terisi",
      earned: Boolean(profile.photo_path && profile.bio?.trim() && profile.experience.length),
    },
    {
      title: "Jelajah olahraga",
      description: "Tambahkan pengalaman di dua olahraga",
      earned: profile.experience.length >= 2,
    },
    {
      title: "Kolektor galeri",
      description: "Tambahkan item pertama ke galeri",
      earned: profile.gallery.length > 0,
    },
    {
      title: "Profil terverifikasi",
      description: "Pengajuan verifikasi disetujui admin",
      earned: profile.is_verified,
    },
  ];
  const completion = [
    { label: "Tambahkan bio", done: Boolean(profile.bio?.trim()) },
    { label: "Tambah pengalaman olahraga", done: profile.experience.length > 0 },
    { label: "Tambah item galeri", done: profile.gallery.length > 0 },
  ];
  const content = (
    <main className={profileStyles.profile}>
      <header className={profileStyles.hero}>
        <div aria-hidden="true" className={profileStyles.banner} />
        <div className={profileStyles.heroBody}>
          {profile.photo_url ? (
            <img
              alt={`Foto profil ${profile.display_name}`}
              src={profile.photo_url}
              className={profileStyles.avatar}
            />
          ) : (
            <div
              aria-label={`Foto profil ${profile.display_name}`}
              role="img"
              className={profileStyles.avatar}
            >
              {profile.display_name
                .split(/\s+/)
                .slice(0, 2)
                .map((part) => part[0])
                .join("")
                .toUpperCase()}
            </div>
          )}
          <div className={profileStyles.identity}>
            <h1 style={{ margin: 0 }}>{profile.display_name}</h1>
            {profile.is_verified ? (
              <span aria-label="Profil terverifikasi" className={profileStyles.verified}>
                ✓ Terverifikasi
              </span>
            ) : null}
            <div className={profileStyles.roleRow}>
              <span className={profileStyles.level}>Level {profile.level}</span>
              {profile.roles
                .filter((role) => role !== "admin")
                .map((role) => (
                  <span className={profileStyles.role} key={role}>
                    {role === "user" ? "Pemain" : role === "coach" ? "Coach" : "Pemilik lapangan"}
                  </span>
                ))}
            </div>
            {/* TODO(integration): accounts profile belum menyediakan status VIP. */}
            <div style={{ marginTop: 8 }}>
              <VipBadge isVip={false} />
            </div>
          </div>
          {editable ? (
            <div className={profileStyles.actions}>
              <VipSubscribeButton />
              <Link className={profileStyles.actionLink} href="/profile/edit" onClick={onNavigate}>
                Ubah profil
              </Link>
            </div>
          ) : null}
        </div>
      </header>
      {profile.age !== null || profile.bio ? (
        <div className={profileStyles.about}>
          {profile.age !== null ? <p className={profileStyles.muted}>Usia: {profile.age}</p> : null}
          {profile.bio ? <p>{profile.bio}</p> : null}
        </div>
      ) : null}
      {editable ? <VerificationPanel isVerified={profile.is_verified} /> : null}
      <section aria-labelledby="achievement-title" className={profileStyles.section}>
        <div className={profileStyles.sectionHeader}>
          <h2 id="achievement-title">Pencapaian</h2>
        </div>
        <div className={profileStyles.achievementGrid}>
          {achievements.map((achievement) => (
            <div
              className={`${profileStyles.achievement} ${
                achievement.earned ? profileStyles.earned : profileStyles.locked
              }`}
              key={achievement.title}
            >
              <strong>
                {achievement.earned ? "🏅 " : "🔒 "}
                {achievement.title}
              </strong>
              <span>{achievement.description}</span>
            </div>
          ))}
        </div>
      </section>
      <section aria-labelledby="experience-title" className={profileStyles.section}>
        <div className={profileStyles.sectionHeader}>
          <h2 id="experience-title">Pengalaman olahraga</h2>
          {editable ? (
            <Link className={profileStyles.sectionLink} href="/profile/edit" onClick={onNavigate}>
              Tambah
            </Link>
          ) : null}
        </div>
        {profile.experience.length ? (
          <ul>
            {profile.experience.map((item) => (
              <li key={item.sport}>
                {sports.find((sport) => sport.value === item.sport)?.label ?? item.sport}
                {item.years === null ? "" : ` · ${item.years} tahun`}
                {item.notes ? ` · ${item.notes}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <div className={profileStyles.experienceCard}>Belum ada pengalaman yang ditambahkan.</div>
        )}
      </section>
      <section aria-labelledby="gallery-title" className={profileStyles.section}>
        <div className={profileStyles.sectionHeader}>
          <h2 id="gallery-title">Galeri</h2>
          {editable ? (
            <Link className={profileStyles.sectionLink} href="/profile/edit" onClick={onNavigate}>
              Tambah
            </Link>
          ) : null}
        </div>
        {profile.gallery.length ? (
          <div className={profileStyles.mediaGrid}>
            {profile.gallery.map((item) => (
              <GalleryCard item={item} key={item.id} />
            ))}
          </div>
        ) : (
          <p>Belum ada item galeri.</p>
        )}
      </section>
      <section aria-labelledby="activity-title" className={profileStyles.section}>
        <div className={profileStyles.sectionHeader}>
          <h2 id="activity-title">Aktivitas</h2>
        </div>
        <TabBar
          label="Aktivitas profil"
          onChange={setActiveTab}
          tabs={tabs.map((tab) => ({ value: tab, label: tab }))}
          value={activeTab}
        />
        <EmptyState title={`Aktivitas ${activeTab.toLowerCase()} belum tersedia`} />
      </section>
    </main>
  );
  if (embedded) return content;

  return (
    <ProfilePageShell
      rightPanel={
        <RightPanel title="Profil Peluit">
          <p className={pageStyles.muted}>Kelola informasi dan aktivitas olahraga kamu.</p>
          {editable ? (
            <section aria-labelledby="completion-title">
              <h2 id="completion-title">Lengkapi profilmu</h2>
              <p className={pageStyles.muted}>Profil lengkap membantu orang lain mengenalmu.</p>
              <progress
                max={completion.length}
                value={completion.filter((item) => item.done).length}
              />
              <ul className={profileStyles.completionList}>
                {completion.map((item) => (
                  <li className={item.done ? profileStyles.completed : ""} key={item.label}>
                    <span aria-hidden="true">{item.done ? "✓" : "○"}</span>
                    {item.label}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </RightPanel>
      }
    >
      {content}
    </ProfilePageShell>
  );
}

type VerificationStatus = Awaited<ReturnType<typeof accountsApi.getVerificationStatus>>;

function VerificationPanel({ isVerified }: { isVerified: boolean }) {
  const [status, setStatus] = useState<VerificationStatus | null>(null);
  const [note, setNote] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    accountsApi
      .getVerificationStatus()
      .then((result) => {
        if (active) setStatus(result);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Status gagal dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await accountsApi.submitVerificationRequest({
        note,
        proof_url: proofUrl.trim() || null,
      });
      setStatus(await accountsApi.getVerificationStatus());
      setMessage("Pengajuan terkirim dan menunggu tinjauan admin.");
      setNote("");
      setProofUrl("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pengajuan verifikasi gagal dikirim.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="verification-title" style={styles.panel}>
      <h2 id="verification-title">Verifikasi profil</h2>
      {isVerified || status?.is_verified ? (
        <p role="status">Profil kamu sudah terverifikasi.</p>
      ) : loading ? (
        <p role="status">Memeriksa status verifikasi...</p>
      ) : status?.request?.status === "pending" ? (
        <p role="status">Pengajuan verifikasi sedang ditinjau admin.</p>
      ) : (
        <>
          {status?.request?.status === "rejected" ? (
            <p>
              Pengajuan sebelumnya ditolak
              {status.request.rejection_reason ? `: ${status.request.rejection_reason}` : "."} Kamu
              dapat mengirim pengajuan baru.
            </p>
          ) : null}
          <p>
            Jelaskan alasan pengajuan. Jika perlu, sertakan tautan publik ke bukti yang tidak memuat
            informasi sensitif.
          </p>
          <form onSubmit={submit}>
            <label style={styles.field}>
              Alasan pengajuan
              <textarea
                required
                minLength={20}
                maxLength={1000}
                onChange={(event) => setNote(event.target.value)}
                style={styles.input}
                value={note}
              />
            </label>
            <label style={styles.field}>
              Tautan bukti (opsional)
              <input
                type="url"
                maxLength={2000}
                onChange={(event) => setProofUrl(event.target.value)}
                style={styles.input}
                value={proofUrl}
              />
            </label>
            <button disabled={saving} style={styles.button} type="submit">
              {saving ? "Mengirim..." : "Ajukan verifikasi"}
            </button>
          </form>
        </>
      )}
      <Message error={error} info={message} />
    </section>
  );
}

function GalleryCard({ item }: { item: GalleryItem }) {
  if (item.kind === "quote") {
    return <blockquote style={styles.panel}>{item.quote_text}</blockquote>;
  }
  if (!item.media_url) return <p>Media tidak tersedia.</p>;
  return item.kind === "photo" ? (
    <img alt="Foto galeri pemain" src={item.media_url} style={{ maxWidth: "100%" }} />
  ) : (
    <video
      controls
      aria-label="Video galeri pemain"
      src={item.media_url}
      style={{ maxWidth: "100%" }}
    />
  );
}

export function MyProfilePage() {
  const { user, me, isLoading, error } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!isLoading && !user) router.replace("/login");
  }, [isLoading, router, user]);

  if (isLoading)
    return (
      <ProfilePageShell>
        <p className={pageStyles.inlineMessage} role="status">
          Memuat profil...
        </p>
      </ProfilePageShell>
    );
  if (error)
    return (
      <ProfilePageShell>
        <Message error={error} />
      </ProfilePageShell>
    );
  if (!me)
    return (
      <ProfilePageShell>
        <p className={pageStyles.inlineMessage} role="status">
          Mengarahkan ke halaman login...
        </p>
      </ProfilePageShell>
    );
  return <ProfileContent editable profile={me} />;
}

export function MyProfilePopup({ onClose }: { onClose: () => void }) {
  const { user, me, isLoading, error } = useMe();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !popupRef.current) return;

      const focusable = popupRef.current.querySelectorAll<HTMLElement>(
        "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
      );
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  if (!user) return null;

  return (
    <div
      className={profileStyles.popupBackdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="profile-popup-title"
        aria-modal="true"
        className={profileStyles.popup}
        ref={popupRef}
        role="dialog"
      >
        <header className={profileStyles.popupHeader}>
          <h2 id="profile-popup-title">Profil kamu</h2>
          <div className={profileStyles.popupActions}>
            <Link href="/profile" onClick={onClose}>
              Profil lengkap
            </Link>
            <LogoutButton compact />
            <button
              aria-label="Tutup profil"
              className={profileStyles.popupClose}
              onClick={onClose}
              ref={closeButtonRef}
              type="button"
            >
              ×
            </button>
          </div>
        </header>
        <div className={profileStyles.popupBody}>
          {isLoading ? (
            <p className={pageStyles.inlineMessage} role="status">
              Memuat profil...
            </p>
          ) : error ? (
            <Message error={error} />
          ) : me ? (
            <ProfileContent editable embedded onNavigate={onClose} profile={me} />
          ) : (
            <p className={pageStyles.inlineMessage} role="status">
              Profil belum tersedia.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export function PublicProfilePage() {
  const { id } = useParams<{ id: string }>();
  const [profile, setProfile] = useState<MeProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    accountsApi.getProfile(id).then(
      (result) => {
        if (active) setProfile(result);
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Profil gagal dimuat.");
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  if (error)
    return (
      <ProfilePageShell>
        <Message error={error} />
      </ProfilePageShell>
    );
  if (!profile)
    return (
      <ProfilePageShell>
        <p className={pageStyles.inlineMessage} role="status">
          Memuat profil...
        </p>
      </ProfilePageShell>
    );
  return <ProfileContent profile={profile} />;
}

async function uploadMedia(file: File, purpose: "photo" | "gallery"): Promise<string> {
  const signed = await accountsApi.signUpload(
    { file_name: file.name, content_type: file.type },
    purpose,
  );
  const { error } = await getSupabase()
    .storage.from("media")
    .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type });
  if (error) throw error;
  return signed.path;
}

export function EditProfilePage() {
  const { user, me, isLoading, error, refresh } = useMe();
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [age, setAge] = useState("");
  const [bio, setBio] = useState("");
  const [sport, setSport] = useState<Sport>("basketball");
  const [years, setYears] = useState("");
  const [notes, setNotes] = useState("");
  const [quote, setQuote] = useState("");
  const [galleryFile, setGalleryFile] = useState<File | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !user) router.replace("/login");
  }, [isLoading, router, user]);
  useEffect(() => {
    if (!me) return;
    setDisplayName(me.display_name);
    setAge(me.age === null ? "" : String(me.age));
    setBio(me.bio ?? "");
  }, [me]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setFormError(null);
    setMessage(null);
    try {
      const photo_path = photoFile ? await uploadMedia(photoFile, "photo") : me?.photo_path;
      await accountsApi.updateMe({
        display_name: displayName,
        age: age ? Number(age) : null,
        bio: bio || null,
        photo_path,
      });
      await refresh();
      setPhotoFile(null);
      setMessage("Profil berhasil disimpan.");
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Profil gagal disimpan.");
    } finally {
      setIsSaving(false);
    }
  }

  async function saveExperience(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setFormError(null);
    setMessage(null);
    try {
      await accountsApi.upsertExperience(sport, {
        years: years ? Number(years) : null,
        notes: notes || null,
      });
      await refresh();
      setMessage("Pengalaman olahraga berhasil disimpan.");
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Pengalaman gagal disimpan.");
    } finally {
      setIsSaving(false);
    }
  }

  async function saveGallery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setFormError(null);
    setMessage(null);
    try {
      let item: GalleryItemInput;
      if (galleryFile) {
        const path = await uploadMedia(galleryFile, "gallery");
        item = {
          kind: galleryFile.type.startsWith("video/") ? "video" : "photo",
          storage_path: path,
        };
      } else {
        item = { kind: "quote", quote_text: quote };
      }
      await accountsApi.addGalleryItem(item);
      await refresh();
      setGalleryFile(null);
      setQuote("");
      setMessage("Item galeri berhasil ditambahkan.");
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Item galeri gagal ditambahkan.");
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteGalleryItem(itemId: string) {
    setIsSaving(true);
    setFormError(null);
    try {
      await accountsApi.removeGalleryItem(itemId);
      await refresh();
      setMessage("Item galeri dihapus.");
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Item galeri gagal dihapus.");
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading)
    return (
      <ProfilePageShell hideCompose title="Ubah profil" backHref="/profile">
        <p className={pageStyles.inlineMessage} role="status">
          Memuat profil...
        </p>
      </ProfilePageShell>
    );
  if (error)
    return (
      <ProfilePageShell hideCompose title="Ubah profil" backHref="/profile">
        <Message error={error} />
      </ProfilePageShell>
    );
  if (!me)
    return (
      <ProfilePageShell hideCompose title="Ubah profil" backHref="/profile">
        <p className={pageStyles.inlineMessage} role="status">
          Mengarahkan ke halaman login...
        </p>
      </ProfilePageShell>
    );

  return (
    <ProfilePageShell hideCompose title="Ubah profil" backHref="/profile">
      <main style={styles.main}>
        <Message error={formError} info={message} />
        <form onSubmit={saveProfile} style={styles.panel}>
          <h2>Informasi profil</h2>
          <label style={styles.field}>
            Nama tampilan
            <input
              required
              maxLength={80}
              onChange={(event) => setDisplayName(event.target.value)}
              style={styles.input}
              value={displayName}
            />
          </label>
          <label style={styles.field}>
            Usia
            <input
              min={5}
              max={100}
              type="number"
              onChange={(event) => setAge(event.target.value)}
              style={styles.input}
              value={age}
            />
          </label>
          <label style={styles.field}>
            Bio
            <textarea
              maxLength={500}
              onChange={(event) => setBio(event.target.value)}
              style={styles.input}
              value={bio}
            />
          </label>
          <label style={styles.field}>
            Foto profil
            <input
              accept="image/jpeg,image/png,image/webp"
              type="file"
              onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <button disabled={isSaving} style={styles.button} type="submit">
            {isSaving ? "Menyimpan..." : "Simpan profil"}
          </button>
        </form>

        <form onSubmit={saveExperience} style={styles.panel}>
          <h2>Pengalaman olahraga</h2>
          <label style={styles.field}>
            Cabang olahraga
            <select
              onChange={(event) => setSport(event.target.value as Sport)}
              style={styles.input}
              value={sport}
            >
              {sports.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label style={styles.field}>
            Lama bermain (tahun)
            <input
              min={0}
              max={80}
              step={0.1}
              type="number"
              onChange={(event) => setYears(event.target.value)}
              style={styles.input}
              value={years}
            />
          </label>
          <label style={styles.field}>
            Catatan
            <textarea
              maxLength={500}
              onChange={(event) => setNotes(event.target.value)}
              style={styles.input}
              value={notes}
            />
          </label>
          <button disabled={isSaving} style={styles.button} type="submit">
            Simpan pengalaman
          </button>
        </form>

        <form onSubmit={saveGallery} style={styles.panel}>
          <h2>Tambah ke galeri</h2>
          <label style={styles.field}>
            Foto atau video
            <input
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
              type="file"
              onChange={(event) => setGalleryFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <label style={styles.field}>
            Atau tambahkan kutipan
            <textarea
              maxLength={1000}
              onChange={(event) => setQuote(event.target.value)}
              style={styles.input}
              value={quote}
            />
          </label>
          <button
            disabled={isSaving || (!galleryFile && !quote.trim())}
            style={styles.button}
            type="submit"
          >
            Tambah item
          </button>
        </form>

        <section style={styles.panel}>
          <h2>Item galeri saat ini</h2>
          {me.gallery.map((item: GalleryItem) => {
            return (
              <div
                key={item.id}
                style={{ alignItems: "center", display: "flex", gap: 12, marginBottom: 10 }}
              >
                <GalleryCard item={item} />
                <button
                  disabled={isSaving}
                  onClick={() => void deleteGalleryItem(item.id)}
                  style={styles.button}
                  type="button"
                >
                  Hapus
                </button>
              </div>
            );
          })}
        </section>
      </main>
    </ProfilePageShell>
  );
}
