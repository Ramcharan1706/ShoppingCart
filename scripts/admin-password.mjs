import { pbkdf2Sync, randomBytes } from "node:crypto";
import { stdin, stdout } from "node:process";
// Supply the password on stdin, not as a command line argument.
let secret = "";
for await (const chunk of stdin) secret += chunk.toString();
secret = secret.replace(/\r?\n$/, "");
if (secret.length < 12 || secret.length > 128) {
  console.error(
    "Supply a unique, strong password of 12–128 characters on stdin.",
  );
  process.exit(1);
}
const salt = randomBytes(16).toString("hex");
stdout.write(
  [
    "pbkdf2-sha256",
    600000,
    salt,
    pbkdf2Sync(secret, Buffer.from(salt, "hex"), 600000, 32, "sha256").toString(
      "hex",
    ),
  ].join("$") + "\n",
);
