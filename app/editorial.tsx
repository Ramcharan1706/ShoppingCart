"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Camera, MessageCircle } from "lucide-react";
import { api, message } from "./client";
import { type Collection, type Config } from "./catalog";

type Go = (s: string) => void;
export function CustomCollections({
  collections,
  go,
}: {
  collections: Collection[];
  go: Go;
}) {
  if (!collections.length) return null;
  return (
    <section
      id="collection-discovery"
      className="section collection-discovery"
      data-reveal
    >
      <div className="editorial-heading">
        <h2>
          Shop <em>collections.</em>
        </h2>
      </div>
      <div className="custom-collection-grid">
        {collections.map((c) => (
          <button
            className="custom-collection"
            key={c.id}
            onClick={() => go("Collection:" + c.id)}
          >
            <img src={c.image} alt="" loading="lazy" />
            <strong>{c.title}</strong>
            <small>{c.description}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
export function Newsletter({ config, open }: { config: Config; open: Go }) {
  const [email, setEmail] = useState(""),
    [consent, setConsent] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  return (
    <section id="newsletter" className="newsletter" data-reveal>
      <div>
        <p className="kicker">A little something special</p>
        <h2>
          Stay in the <em>loop.</em>
        </h2>
        <p>
          {config.demo
            ? "Preview the sign-up experience. Use a sample email; no campaign is sent."
            : "Sign up for collection updates and news from Swathi."}
        </p>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setStatus("");
          setError(false);
          try {
            await api("newsletter", { email, consent });
            setStatus(
              config.demo
                ? "Demo subscription saved. No email is sent."
                : "You're on the list. Subscription saved.",
            );
            setEmail("");
            setConsent(false);
          } catch (err) {
            setError(true);
            setStatus(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor="newsletter-email">Email address</label>
        <div className="newsletter-input">
          <input
            id="newsletter-email"
            type="email"
            required
            maxLength={254}
            placeholder="Your email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="primary" disabled={busy}>
            Subscribe <ArrowRight size={17} />
          </button>
        </div>
        <label className="newsletter-consent">
          <input
            type="checkbox"
            required
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />{" "}
          I agree to receive collection updates.
        </label>
        <button
          type="button"
          className="under"
          onClick={() => open("Privacy policy")}
        >
          Privacy policy
        </button>
        {status && <p role={error ? "alert" : "status"}>{status}</p>}
      </form>
    </section>
  );
}
export function Community({ config }: { config: Config }) {
  const links = [
    {
      label: "Join us on WhatsApp",
      detail: "New collections & store updates",
      url: config.storefront?.whatsappUrl,
      Icon: MessageCircle,
      kind: "whatsapp",
    },
    {
      label: "Follow us on Instagram",
      detail: "Styling ideas & the latest looks",
      url: config.storefront?.instagramUrl,
      Icon: Camera,
      kind: "instagram",
    },
  ];
  return (
    <section id="community" className="community" data-reveal>
      <div className="community-intro">
        <p className="kicker">The Swathi community</p>
        <h2>
          Stay <em>connected.</em>
        </h2>
        <p>Be part of our world of dresses and jewellery.</p>
      </div>
      <div className="community-links">
        {links.map(({ label, detail, url, Icon, kind }) => {
          const content = (
            <>
              <span className={"social-symbol " + kind}>
                <Icon size={24} strokeWidth={1.65} />
              </span>
              <span className="social-description">
                <strong>{label}</strong>
                <small>{detail}</small>
              </span>
              {url ? (
                <span className="social-visit">Visit</span>
              ) : (
                <span className="social-visit">Coming soon</span>
              )}
            </>
          );
          return url ? (
            <a
              key={kind}
              className="social-card"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {content}
            </a>
          ) : (
            <div
              key={kind}
              className="social-card unavailable"
              aria-disabled="true"
            >
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}
export function useEditorialMotion(page: string) {
  useEffect(() => {
    if (
      page !== "Home" ||
      typeof window.IntersectionObserver === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("revealed");
            observer.unobserve(e.target);
          }
        }),
      { threshold: 0.08 },
    );
    document
      .querySelectorAll("[data-reveal]")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [page]);
}
