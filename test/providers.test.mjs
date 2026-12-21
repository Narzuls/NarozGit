import assert from "node:assert/strict";
import { test } from "node:test";
import { createConnection, isCloneUrlAllowed, isPlainCloneUrlAllowed, parseConnections, serializeConnections, withoutToken } from "../connections.ts";
import { azureProvider } from "../providers/azure.ts";
import { bitbucketProvider } from "../providers/bitbucket.ts";
import { bitbucketServerProvider } from "../providers/bitbucketserver.ts";
import { PROVIDER_ENTRIES } from "../ui/providers.ts";
import { githubProvider } from "../providers/github.ts";
import { gitlabProvider } from "../providers/gitlab.ts";

const connection = (overrides) => ({ id: "conn_1", provider: "github", label: "Work", baseUrl: "", organization: "", token: "secret-token", ...overrides });

/** A fetch that answers each request in turn and remembers the urls and headers it saw. */
function fakeFetch(...responses) {
  const calls = [];
  const fetchFunction = async (url, init) => {
    calls.push({ url, headers: init.headers });
    const next = responses.shift();
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: next.headers ?? {} });
  };
  return { fetchFunction, calls };
}

test("GitHub follows the Link header and maps repositories", async () => {
  const item = (id, name) => ({ id, full_name: `me/${name}`, description: "d", clone_url: `https://github.com/me/${name}.git`, private: id === 1, default_branch: "main", pushed_at: "2026-01-01T00:00:00Z" });
  const { fetchFunction, calls } = fakeFetch(
    { body: [item(1, "a")], headers: { link: '<https://api.github.com/user/repos?page=2>; rel="next"' } },
    { body: [item(2, "b")] },
  );
  const repositories = await githubProvider.listRepositories(connection(), fetchFunction);
  assert.deepEqual(repositories.map((repository) => repository.fullName), ["me/a", "me/b"]);
  assert.equal(repositories[0].isPrivate, true);
  assert.equal(repositories[1].isPrivate, false);
  assert.equal(calls[1].url, "https://api.github.com/user/repos?page=2");
  assert.equal(calls[0].headers.Authorization, "Bearer secret-token");
});

test("GitHub Enterprise uses the /api/v3 address and its own host name", () => {
  const enterprise = connection({ baseUrl: "https://git.example.com" });
  assert.equal(githubProvider.allowedHostname(enterprise), "git.example.com");
  assert.equal(githubProvider.allowedHostname(connection()), "github.com");
});

test("GitLab walks x-next-page and sends the private token", async () => {
  const item = (id) => ({ id, path_with_namespace: `group/p${id}`, description: null, http_url_to_repo: `https://gitlab.com/group/p${id}.git`, visibility: "private", default_branch: "main", last_activity_at: "2026-01-01" });
  const { fetchFunction, calls } = fakeFetch({ body: [item(1)], headers: { "x-next-page": "2" } }, { body: [item(2)], headers: { "x-next-page": "" } });
  const repositories = await gitlabProvider.listRepositories(connection({ provider: "gitlab" }), fetchFunction);
  assert.equal(repositories.length, 2);
  assert.equal(repositories[0].description, "");
  assert.ok(calls[1].url.endsWith("&page=2"));
  assert.equal(calls[0].headers["PRIVATE-TOKEN"], "secret-token");
});

test("Azure DevOps strips the user name from the clone address and skips disabled repositories", async () => {
  const { fetchFunction, calls } = fakeFetch({
    body: { value: [
      { id: "1", name: "web", remoteUrl: "https://acme@dev.azure.com/acme/Shop/_git/web", defaultBranch: "refs/heads/main", project: { name: "Shop", visibility: "private" } },
      { id: "2", name: "old", remoteUrl: "https://acme@dev.azure.com/acme/Shop/_git/old", isDisabled: true, project: { name: "Shop" } },
    ] },
  });
  const repositories = await azureProvider.listRepositories(connection({ provider: "azure", organization: "acme" }), fetchFunction);
  assert.equal(repositories.length, 1);
  assert.equal(repositories[0].cloneUrl, "https://dev.azure.com/acme/Shop/_git/web");
  assert.equal(repositories[0].fullName, "Shop/web");
  assert.equal(repositories[0].defaultBranch, "main");
  assert.equal(calls[0].headers.Authorization, `Basic ${Buffer.from(":secret-token").toString("base64")}`);
});

test("a rejected token gives a readable message", async () => {
  const { fetchFunction } = fakeFetch({ status: 401, body: {} });
  await assert.rejects(githubProvider.listRepositories(connection(), fetchFunction), /rejected the token/);
});

test("git authorization headers use each provider's user name", () => {
  const decode = (header) => Buffer.from(header.replace("Basic ", ""), "base64").toString();
  assert.equal(decode(githubProvider.gitAuthorizationHeader(connection())), "x-access-token:secret-token");
  assert.equal(decode(gitlabProvider.gitAuthorizationHeader(connection())), "oauth2:secret-token");
  assert.equal(decode(azureProvider.gitAuthorizationHeader(connection())), ":secret-token");
});

test("isCloneUrlAllowed only accepts https on the account's own host", () => {
  assert.equal(isCloneUrlAllowed("https://github.com/me/a.git", "github.com"), true);
  assert.equal(isCloneUrlAllowed("http://github.com/me/a.git", "github.com"), false);
  assert.equal(isCloneUrlAllowed("https://evil.example/me/a.git", "github.com"), false);
  assert.equal(isCloneUrlAllowed("https://github.com@evil.example/a.git", "github.com"), false);
  assert.equal(isCloneUrlAllowed("https://user:pw@github.com/a.git", "github.com"), false);
  assert.equal(isCloneUrlAllowed("not a url", "github.com"), false);
});

test("createConnection validates input and the saved list round-trips without leaking the token", () => {
  assert.throws(() => createConnection({ provider: "github", label: " ", baseUrl: "", organization: "", token: "t" }), /name/);
  assert.throws(() => createConnection({ provider: "azure", label: "A", baseUrl: "", organization: "", token: "t" }), /organization/);
  assert.throws(() => createConnection({ provider: "gitlab", label: "A", baseUrl: "http://gitlab.local", organization: "", token: "t" }), /https/);
  const created = createConnection({ provider: "gitlab", label: " Home ", baseUrl: "https://gitlab.example.com/", organization: "ignored", token: " t " });
  assert.equal(created.label, "Home");
  assert.equal(created.baseUrl, "https://gitlab.example.com");
  assert.equal(created.organization, "");
  assert.equal(created.token, "t");
  assert.deepEqual(parseConnections(serializeConnections([created])), [created]);
  assert.equal("token" in withoutToken(created), false);
  assert.deepEqual(parseConnections("not json"), []);
  assert.deepEqual(parseConnections(undefined), []);
});

test("a browser (oauth) login is sent as a Bearer token to GitLab and Azure DevOps", async () => {
  const gitlab = fakeFetch({ body: [], headers: { "x-next-page": "" } });
  await gitlabProvider.listRepositories(connection({ provider: "gitlab", tokenKind: "oauth" }), gitlab.fetchFunction);
  assert.equal(gitlab.calls[0].headers.Authorization, "Bearer secret-token");
  assert.equal(gitlab.calls[0].headers["PRIVATE-TOKEN"], undefined);
  const azure = fakeFetch({ body: { value: [] } });
  await azureProvider.listRepositories(connection({ provider: "azure", organization: "acme", tokenKind: "oauth" }), azure.fetchFunction);
  assert.equal(azure.calls[0].headers.Authorization, "Bearer secret-token");
});

test("Bitbucket.org follows next, strips the user name and uses Bearer for a browser login", async () => {
  const item = (uuid, name) => ({ uuid, full_name: `team/${name}`, description: "", is_private: true, mainbranch: { name: "main" }, updated_on: "2026-01-01", links: { clone: [{ name: "https", href: `https://bob@bitbucket.org/team/${name}.git` }, { name: "ssh", href: "git@bitbucket.org:team/x.git" }] } });
  const { fetchFunction, calls } = fakeFetch({ body: { values: [item("{1}", "a")], next: "https://api.bitbucket.org/2.0/repositories?page=2" } }, { body: { values: [item("{2}", "b")] } });
  const repositories = await bitbucketProvider.listRepositories(connection({ provider: "bitbucket", tokenKind: "oauth" }), fetchFunction);
  assert.deepEqual(repositories.map((repository) => repository.fullName), ["team/a", "team/b"]);
  assert.equal(repositories[0].cloneUrl, "https://bitbucket.org/team/a.git");
  assert.equal(repositories[0].defaultBranch, "main");
  assert.equal(calls[0].headers.Authorization, "Bearer secret-token");
  assert.equal(calls[1].url, "https://api.bitbucket.org/2.0/repositories?page=2");
  assert.equal(bitbucketProvider.allowedHostname(connection({ provider: "bitbucket" })), "bitbucket.org");
});

test("Bitbucket.org token accounts use Basic with the user name", async () => {
  const { fetchFunction, calls } = fakeFetch({ body: { values: [] } });
  await bitbucketProvider.listRepositories(connection({ provider: "bitbucket", username: "bob" }), fetchFunction);
  assert.equal(calls[0].headers.Authorization, `Basic ${Buffer.from("bob:secret-token").toString("base64")}`);
  assert.equal(bitbucketProvider.gitAuthorizationHeader(connection({ provider: "bitbucket", username: "bob" })), `Basic ${Buffer.from("bob:secret-token").toString("base64")}`);
});

test("Bitbucket Data Center pages with nextPageStart and works under a context path", async () => {
  const item = (id, slug) => ({ id, slug, project: { key: "PRJ" }, public: false, links: { clone: [{ name: "http", href: `https://bob@git.example.com/bitbucket/scm/prj/${slug}.git` }] } });
  const { fetchFunction, calls } = fakeFetch(
    { body: { values: [item(1, "a")], isLastPage: false, nextPageStart: 100 } },
    { body: { values: [item(2, "b")], isLastPage: true } },
  );
  const server = connection({ provider: "bitbucketserver", baseUrl: "https://git.example.com/bitbucket/" });
  const repositories = await bitbucketServerProvider.listRepositories(server, fetchFunction);
  assert.deepEqual(repositories.map((repository) => repository.fullName), ["PRJ/a", "PRJ/b"]);
  assert.equal(repositories[0].cloneUrl, "https://git.example.com/bitbucket/scm/prj/a.git");
  assert.equal(calls[0].url, "https://git.example.com/bitbucket/rest/api/1.0/repos?limit=100&start=0");
  assert.equal(calls[1].url, "https://git.example.com/bitbucket/rest/api/1.0/repos?limit=100&start=100");
  assert.equal(calls[0].headers.Authorization, "Bearer secret-token");
  assert.equal(bitbucketServerProvider.allowedHostname(server), "git.example.com");
  assert.equal(bitbucketServerProvider.gitAuthorizationHeader(server), "Bearer secret-token");
});

test("createConnection checks what each provider needs", () => {
  assert.throws(() => createConnection({ provider: "bitbucket", label: "B", baseUrl: "", organization: "", token: "t" }), /user name/);
  assert.throws(() => createConnection({ provider: "bitbucketserver", label: "B", baseUrl: "", organization: "", token: "t" }), /server address/);
  const created = createConnection({ provider: "bitbucket", label: "B", baseUrl: "https://ignored.example", organization: "", token: "t", username: " bob " });
  assert.equal(created.username, "bob");
  assert.equal(created.baseUrl, "");
  const server = createConnection({ provider: "bitbucketserver", label: "DC", baseUrl: "https://git.example.com/bitbucket/", organization: "", token: "t" });
  assert.equal(server.baseUrl, "https://git.example.com/bitbucket");
});

test("isPlainCloneUrlAllowed accepts normal addresses and refuses helpers and options", () => {
  assert.equal(isPlainCloneUrlAllowed("https://github.com/me/a.git"), true);
  assert.equal(isPlainCloneUrlAllowed("ssh://git@host/me/a.git"), true);
  assert.equal(isPlainCloneUrlAllowed("git@github.com:me/a.git"), true);
  assert.equal(isPlainCloneUrlAllowed("-oProxyCommand=calc"), false);
  assert.equal(isPlainCloneUrlAllowed("ext::sh -c calc"), false);
  assert.equal(isPlainCloneUrlAllowed("file:///c:/repo"), false);
  assert.equal(isPlainCloneUrlAllowed("just words"), false);
});

test("the provider list is exactly the eight entries, in order", () => {
  assert.deepEqual(PROVIDER_ENTRIES.map((entry) => entry.label), [
    "Clone with URL", "GitHub.com", "GitHub Enterprise Server", "GitLab.com", "GitLab (Self-Managed)", "Bitbucket.org", "Bitbucket Data Center", "Azure DevOps",
  ]);
});
