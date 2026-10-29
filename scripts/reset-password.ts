/**
 * Break-glass password reset for the single-owner dashboard.
 *
 * Usage:
 *   npm run auth:reset -- --username owner
 *
 * The new password is read from AUTH_RESET_PASSWORD when set (useful in
 * containers), otherwise it is prompted without echo. Every existing session is
 * revoked and a fresh recovery code is printed once.
 */
import { closeDatabase, getUserByUsername, updatePassword } from "../lib/scans/db";
import { hashPassword } from "../lib/scans/crypto";
import { validateNewPassword } from "../lib/scans/auth-input";
import { generateRecoveryCode, hashRecoveryCode } from "../lib/scans/recovery";

function argumentValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const direct = process.argv.find((arg) => arg.startsWith(prefix));
  if (direct) return direct.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1) return process.argv[index + 1];
  return undefined;
}

function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return (async () => {
      process.stdout.write(question);
      const chunks: Buffer[] = [];
      for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
      process.stdout.write("\n");
      return Buffer.concat(chunks).toString("utf8").trim();
    })();
  }

  process.stdout.write(question);
  return new Promise((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";

    const finish = (error?: Error) => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.off("data", onData);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          finish();
          return;
        }
        if (char === "\u0003") {
          finish(new Error("Cancelled"));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        value += char;
      }
    };

    stdin.on("data", onData);
  });
}

async function main() {
  const username = argumentValue("username");
  if (!username) {
    process.stderr.write("Usage: npm run auth:reset -- --username <name>\n");
    process.exitCode = 1;
    return;
  }

  const fromEnv = Boolean(process.env.AUTH_RESET_PASSWORD);
  const password = process.env.AUTH_RESET_PASSWORD || (await promptHidden("New password: "));
  const validationError = validateNewPassword(password);
  if (validationError) {
    process.stderr.write(`${validationError}\n`);
    process.exitCode = 1;
    return;
  }
  if (!fromEnv && process.stdin.isTTY) {
    const confirmation = await promptHidden("Confirm password: ");
    if (confirmation !== password) {
      process.stderr.write("Passwords do not match.\n");
      process.exitCode = 1;
      return;
    }
  }

  const user = await getUserByUsername(username);
  if (!user) {
    process.stderr.write(`No dashboard account named "${username}".\n`);
    process.exitCode = 1;
    return;
  }

  const recoveryCode = generateRecoveryCode();
  const [passwordHash, recoveryCodeHash] = await Promise.all([
    hashPassword(password),
    hashRecoveryCode(recoveryCode),
  ]);
  await updatePassword(user.id, passwordHash, { recoveryCodeHash });

  process.stdout.write(
    [
      "",
      `Password updated for "${user.username}". All existing sessions were signed out.`,
      "",
      "New recovery code (shown only once — store it somewhere safe):",
      `  ${recoveryCode}`,
      "",
    ].join("\n"),
  );
}

main()
  .catch((error) => {
    const connectionFailure =
      error instanceof Error && (error.name === "AggregateError" || /ECONNREFUSED|ENOTFOUND|ETIMEDOUT/.test(error.message));
    const message = connectionFailure
      ? "Could not connect to PostgreSQL."
      : error instanceof Error
        ? error.message || error.name || "Password reset failed"
        : "Password reset failed";
    process.stderr.write(`${message}\n`);
    process.stderr.write("Check that DATABASE_URL points to a running PostgreSQL instance.\n");
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabase().catch(() => undefined);
  });
