import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { authorizationHeaderFor, credentialInput, parseCredentialOutput, readStoredCredential, signIn, signOut } from "../git/credentials.ts";

/** A stand-in for Git Credential Manager: answers "get" with a login when asked to, and records "store" and "erase". */
function fakeHelper({ hasLogin }) {
  const folder = mkdtempSync(path.join(os.tmpdir(), "git-view-helper-"));
  const recordFile = path.join(folder, "record.txt").replaceAll("\\", "/");
  const script = [
    "f() {",
    `if [ "$1" = get ] && [ "${hasLogin}" = yes ]; then printf 'username=alice\\npassword=s3cret\\n'; fi;`,
    `if [ "$1" = store ]; then cat > "${recordFile}"; fi;`,
    `if [ "$1" = erase ]; then printf erased > "${recordFile}"; fi;`,
    "}; f",
  ].join(" ");
  return { helperArguments: ["-c", "credential.helper=", "-c", `credential.helper=!${script}`], recordFile };
}

test("credentialInput asks for the right host, and Azure DevOps also names the organization", () => {
  assert.equal(credentialInput("github", ""), "protocol=https\nhost=github.com\n\n");
  assert.equal(credentialInput("gitlab", ""), "protocol=https\nhost=gitlab.com\n\n");
  assert.equal(credentialInput("bitbucket", ""), "protocol=https\nhost=bitbucket.org\n\n");
  assert.equal(credentialInput("azure", "acme"), "protocol=https\nhost=dev.azure.com\npath=acme\n\n");
});

test("parseCredentialOutput reads a login, copes with CRLF and rejects an answer without a password", () => {
  assert.deepEqual(parseCredentialOutput("protocol=https\r\nusername=alice\r\npassword=pw=with=equals\r\n"), { username: "alice", password: "pw=with=equals" });
  assert.equal(parseCredentialOutput("username=alice\n"), null);
  assert.equal(parseCredentialOutput(""), null);
});

test("authorizationHeaderFor is the header git itself would send", () => {
  assert.equal(authorizationHeaderFor({ username: "alice", password: "pw" }), `Basic ${Buffer.from("alice:pw").toString("base64")}`);
});

test("readStoredCredential returns the stored login silently, and null when there is none", async () => {
  const withLogin = fakeHelper({ hasLogin: "yes" });
  assert.deepEqual(await readStoredCredential("github", "", withLogin.helperArguments), { username: "alice", password: "s3cret" });
  const withoutLogin = fakeHelper({ hasLogin: "no" });
  assert.equal(await readStoredCredential("github", "", withoutLogin.helperArguments), null);
});

test("signIn returns the login and stores it, and signOut removes it", async () => {
  const helper = fakeHelper({ hasLogin: "yes" });
  const credential = await signIn("gitlab", "", helper.helperArguments);
  assert.equal(credential.username, "alice");
  assert.ok(existsSync(helper.recordFile));
  const stored = readFileSync(helper.recordFile, "utf8");
  assert.match(stored, /host=gitlab\.com/);
  assert.match(stored, /username=alice/);
  await signOut("gitlab", "", helper.helperArguments);
  assert.equal(readFileSync(helper.recordFile, "utf8"), "erased");
});

test("signIn explains a sign-in that did not finish", async () => {
  const helper = fakeHelper({ hasLogin: "no" });
  await assert.rejects(signIn("github", "", helper.helperArguments), /./);
});
