"use client";
import { useState } from "react";
import {
  UserRound,
  ShieldCheck,
  LogOut,
  MapPin,
  Eye,
  EyeOff,
} from "lucide-react";
import type { Account, Address, Config } from "./catalog";
import { api, message } from "./client";
export function AddressFields({
  defaults,
  email,
  demo = false,
}: {
  defaults?: Address | null;
  email: string;
  demo?: boolean;
}) {
  return (
    <div className="fields">
      {(
        [
          ["name", "Full name", "name"],
          ["email", "Email address", "email"],
          ["phone", "Mobile number (+91)", "tel-national"],
          ["street", "House number, street and area", "street-address"],
          ["city", "City", "address-level2"],
          ["state", "State / UT", "address-level1"],
          ["pin", "PIN code", "postal-code"],
        ] as const
      ).map(([n, label, ac]) => (
        <label key={n}>
          {label}
          <input
            name={n}
            required
            defaultValue={n === "email" ? email : defaults?.[n]}
            readOnly={n === "email" && !!email}
            maxLength={n === "phone" ? 10 : n === "pin" ? 6 : 120}
            type={n === "email" ? "email" : n === "phone" ? "tel" : "text"}
            inputMode={["phone", "pin"].includes(n) ? "numeric" : undefined}
            autoComplete={demo ? "off" : ac}
            pattern={
              n === "phone"
                ? "[6-9][0-9]{9}"
                : n === "pin"
                  ? "[1-9][0-9]{5}"
                  : ".*\\S.*"
            }
            title={
              n === "phone"
                ? "10-digit Indian mobile number"
                : n === "pin"
                  ? "6-digit PIN code"
                  : label
            }
          />
        </label>
      ))}
    </div>
  );
}
export function Profile({
  config,
  profile,
  onRefresh,
  onLogout,
}: {
  config: Config;
  profile: Account | null;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const email = config.email || "";
  const [mode, setMode] = useState<
      "login" | "register" | "forgot" | "reset" | "confirm"
    >("login"),
    [err, set] = useState(""),
    [notice, say] = useState(""),
    [busy, wait] = useState(false),
    [visible, reveal] = useState(false),
    [address, toggle] = useState(!!profile?.address),
    [editing, edit] = useState(false),
    [verify, setVerify] = useState<"email" | "">(""),
    [recoveryEmail, setRecoveryEmail] = useState("");
  function switchMode(next: typeof mode) {
    setMode(next);
    set("");
    say("");
    reveal(false);
  }
  async function perform(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    set("");
    say("");
    try {
      await fn();
    } catch (e) {
      set(message(e));
    } finally {
      wait(false);
    }
  }
  const status = (
    <>
      {err && (
        <p role="alert" className="alert">
          {err}
        </p>
      )}
      {notice && (
        <p role="status" className="hint">
          {notice}
        </p>
      )}
    </>
  );
  function passwordField(label: string, name: string, fresh: boolean) {
    return (
      <label>
        {label}
        <div className="password-field">
          <input
            name={name}
            type={visible ? "text" : "password"}
            autoComplete={fresh ? "new-password" : "current-password"}
            required
            minLength={fresh ? 8 : 1}
            maxLength={128}
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => reveal(!visible)}
          >
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
      </label>
    );
  }
  if (!profile)
    return (
      <div className="identity">
        <UserRound size={29} />
        <h2>
          {mode === "login"
            ? "Welcome to Swathi"
            : mode === "register"
              ? "Create your account"
              : mode === "forgot"
                ? "Forgot password?"
                : mode === "confirm"
                  ? "Verify your email"
                  : "Reset password"}
        </h2>
        {["login", "register"].includes(mode) && (
          <div className="auth-tabs">
            <button
              type="button"
              className={mode === "login" ? "active" : ""}
              onClick={() => switchMode("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              className={mode === "register" ? "active" : ""}
              onClick={() => switchMode("register")}
            >
              Create account
            </button>
          </div>
        )}
        {config.authMode === "disabled" && (
          <p className="alert" role="alert">
            Account service is temporarily unavailable. Please contact the
            store.
          </p>
        )}
        <form
          key={mode}
          className="profile auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            void perform(async () => {
              if (
                (mode === "register" || mode === "reset") &&
                data.password !== data.confirm
              )
                throw Error("Passwords do not match.");
              const result = await api("auth/" + mode, data);
              if (mode === "register" && result.verificationRequired) {
                setRecoveryEmail(String(data.email));
                setMode("confirm");
                say(result.message);
              } else if (mode === "register" && result.signInRequired) {
                switchMode("login");
                say(result.message);
              } else if (mode === "forgot") {
                setRecoveryEmail(String(data.email));
                setMode("reset");
                say(result.message);
              } else if (mode === "confirm" && result.signInRequired) {
                switchMode("login");
                say(result.message);
              } else if (mode === "reset") {
                switchMode("login");
                say("Password updated. Sign in with your new password.");
              } else {
                await onRefresh();
                setMode("login");
              }
            });
          }}
        >
          {mode === "register" && (
            <label>
              Full name
              <input name="name" autoComplete="name" maxLength={80} required />
            </label>
          )}
          {mode === "login" ? (
            <label>
              {config.mobileLogin === false
                ? "Email address"
                : "Email or mobile number"}
              <input
                name="identifier"
                autoComplete="username"
                required
                maxLength={254}
                placeholder={
                  config.mobileLogin === false
                    ? "you@example.com"
                    : "you@example.com or 9876543210"
                }
              />
            </label>
          ) : (
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                defaultValue={
                  mode === "reset" || mode === "confirm" ? recoveryEmail : ""
                }
                required
              />
            </label>
          )}
          {mode === "register" && (
            <label>
              Mobile number (+91)
              <input
                name="phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                pattern="[6-9][0-9]{9}"
                maxLength={10}
                placeholder="10-digit mobile number"
                required
              />
            </label>
          )}
          {(mode === "reset" || mode === "confirm") && (
            <label>
              Code from email
              <input
                name="code"
                autoComplete="one-time-code"
                required
                maxLength={config.authMode === "managed" ? 10 : 43}
                inputMode={
                  config.authMode === "managed" ? "numeric" : undefined
                }
              />
            </label>
          )}
          {mode !== "forgot" &&
            mode !== "confirm" &&
            passwordField(
              mode === "reset" ? "New password" : "Password",
              "password",
              mode !== "login",
            )}
          {(mode === "register" || mode === "reset") && (
            <>
              {passwordField("Confirm password", "confirm", true)}
              <small>Use at least 8 characters.</small>
            </>
          )}
          {mode === "forgot" && (
            <p>Enter your verified account email to receive a reset code.</p>
          )}
          {mode === "confirm" && (
            <p>
              Enter the code from your confirmation email. You can request
              another code if it expired.
            </p>
          )}
          {status}
          <button
            className="primary full"
            disabled={busy || config.authMode === "disabled"}
          >
            {busy
              ? "Please wait…"
              : mode === "login"
                ? "Sign in"
                : mode === "register"
                  ? "Create account"
                  : mode === "forgot"
                    ? "Send reset code"
                    : mode === "confirm"
                      ? "Verify email"
                      : "Update password"}
          </button>
          {mode === "login" ? (
            <button
              type="button"
              className="under"
              onClick={() => switchMode("forgot")}
            >
              Forgot password?
            </button>
          ) : mode !== "register" ? (
            <button
              type="button"
              className="under"
              onClick={() => switchMode("login")}
            >
              Back to sign in
            </button>
          ) : null}
          {mode === "login" && config.authMode === "managed" && config.signupVerificationRequired !== false && (
            <button
              className="under"
              type="button"
              onClick={() => switchMode("confirm")}
            >
              Verify your email
            </button>
          )}
          {mode === "confirm" && (
            <button
              type="button"
              className="under"
              disabled={busy}
              onClick={(e) => {
                const email =
                  (
                    e.currentTarget.form?.elements.namedItem(
                      "email",
                    ) as HTMLInputElement | null
                  )?.value || "";
                void perform(async () => {
                  const result = await api("auth/resend", { email });
                  say(result.message);
                });
              }}
            >
              Resend confirmation code
            </button>
          )}
          {mode === "register" && (
            <small>
              {config.authMode === "managed"
                ? config.signupVerificationRequired === false
                  ? "Your mobile number is used for delivery only."
                  : "Confirm your email to activate your account. Your mobile number is used for delivery only."
                : "This local demo does not send live verification messages by default."}
            </small>
          )}
        </form>
      </div>
    );
  return (
    <div className="identity">
      <div>
        <h2>Hello, {profile.name}</h2>
        <small>
          <ShieldCheck size={18} />
          {email}
          {config.emailVerified ? " · Verified" : config.signupVerificationRequired === false ? " · Not verified" : ""}
        </small>
        {config.phone && (
          <small>
            +91 {config.phone}
            {config.phoneVerified ? " · Verified" : ""}
          </small>
        )}
      </div>
      {!config.admin && (
        <div className="verification">
          {!config.emailVerified && config.signupVerificationRequired !== false && (
            <button
              className="secondary full"
              disabled={busy || !config.mail}
              onClick={() =>
                perform(async () => {
                  await api("auth/email-send", {});
                  setVerify("email");
                  say("Check your email for the verification code.");
                })
              }
            >
              {config.mail ? "Verify email" : "Email verification unavailable"}
            </button>
          )}
          {verify && (
            <form
              className="profile"
              onSubmit={(e) => {
                e.preventDefault();
                const data = Object.fromEntries(new FormData(e.currentTarget));
                void perform(async () => {
                  await api("auth/" + verify + "-confirm", data);
                  setVerify("");
                  await onRefresh();
                  say("Contact verified.");
                });
              }}
            >
              <label>
                Verification code
                <input
                  name="code"
                  autoComplete="one-time-code"
                  required
                  maxLength={43}
                />
              </label>
              <button className="primary full" disabled={busy}>
                Confirm code
              </button>
            </form>
          )}
        </div>
      )}
      {!editing ? (
        <button
          className="under"
          onClick={() => {
            toggle(!!profile.address);
            edit(true);
          }}
        >
          <MapPin size={18} />
          Edit profile &amp; delivery address
        </button>
      ) : (
        <form
          className="profile"
          onSubmit={(e) => {
            e.preventDefault();
            const { display, ...shipping } = Object.fromEntries(
              new FormData(e.currentTarget),
            );
            void perform(async () => {
              await api("profile", {
                name: display,
                address: address ? shipping : null,
              });
              await onRefresh();
              edit(false);
              say("Profile updated.");
            });
          }}
        >
          <label>
            Display name
            <input
              name="display"
              maxLength={80}
              defaultValue={profile.name}
              required
              autoComplete="name"
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={address}
              onChange={(e) => toggle(e.target.checked)}
            />{" "}
            Save a delivery address
          </label>
          {address && (
            <AddressFields defaults={profile.address} email={email} />
          )}
          <button className="primary full" disabled={busy}>
            Save changes
          </button>
          <button type="button" className="under" onClick={() => edit(false)}>
            Cancel
          </button>
        </form>
      )}
      {status}
      <button
        className="logout"
        disabled={busy}
        onClick={() =>
          perform(async () => {
            await onLogout();
            switchMode("login");
            edit(false);
            setVerify("");
          })
        }
      >
        <LogOut size={16} /> Sign out
      </button>
    </div>
  );
}
