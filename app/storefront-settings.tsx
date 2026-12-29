"use client";
import { useEffect, useState } from "react";
import { type StorefrontSettings } from "./catalog";
import { api, message } from "./client";

type Settings = StorefrontSettings & { revision: number };

export function StorefrontManager({
  onChange,
}: {
  onChange: (settings: StorefrontSettings) => void;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let mounted = true;
    api("admin/storefront", {})
      .then((data) => {
        if (mounted) setSettings(data);
      })
      .catch((e) => {
        if (mounted) {
          setFailed(true);
          setStatus(message(e));
        }
      });
    return () => {
      mounted = false;
    };
  }, []);
  return (
    <div className="storefront-manager">
      <h3>Social links & optional features</h3>
      <p>
        Add your official links whenever they're ready. Changes take effect on
        the storefront when saved; empty links show “Coming soon.”
      </p>
      {status && (
        <p
          className={failed ? "alert" : "hint"}
          role={failed ? "alert" : "status"}
        >
          {status}
        </p>
      )}
      {settings ? (
        <form
          className="editor settings-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setStatus("");
            setFailed(false);
            try {
              const saved: Settings = await api("admin/storefront", settings);
              setSettings(saved);
              onChange({
                whatsappUrl: saved.whatsappUrl,
                instagramUrl: saved.instagramUrl,
                newsletterEnabled: saved.newsletterEnabled,
              });
              setStatus("Storefront settings saved.");
            } catch (e) {
              setFailed(true);
              setStatus(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label htmlFor="whatsapp-url">
            WhatsApp group, channel or chat link
          </label>
          <input
            id="whatsapp-url"
            type="url"
            placeholder="https://chat.whatsapp.com/…"
            value={settings.whatsappUrl}
            maxLength={1024}
            onChange={(e) =>
              setSettings({ ...settings, whatsappUrl: e.target.value })
            }
          />
          <small>
            Paste a valid WhatsApp invitation, channel or wa.me link. Leave
            empty to disable it.
          </small>
          <label htmlFor="instagram-url">Instagram profile link</label>
          <input
            id="instagram-url"
            type="url"
            placeholder="https://www.instagram.com/…"
            value={settings.instagramUrl}
            maxLength={1024}
            onChange={(e) =>
              setSettings({ ...settings, instagramUrl: e.target.value })
            }
          />
          <small>Paste your official Instagram profile URL.</small>
          <label className="settings-checkbox">
            <input
              type="checkbox"
              checked={settings.newsletterEnabled}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  newsletterEnabled: e.target.checked,
                })
              }
            />{" "}
            Enable email newsletter (optional)
          </label>
          <small>
            Off by default. Disabling it hides the signup and stops new
            subscriptions; existing subscriber records are preserved.
          </small>
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : "Save storefront settings"}
          </button>
        </form>
      ) : !failed ? (
        <p className="hint">Loading storefront settings…</p>
      ) : null}
    </div>
  );
}
