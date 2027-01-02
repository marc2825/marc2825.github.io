import assert from "node:assert/strict";
import { test } from "node:test";
import { categories, fetchPublicRepos, findMissingSummaries, keepUnpublishedRepos, updateReadme as updateReadmeWith } from "../scripts/update-public-repos.mjs";

// Most tests list only the repositories they pass; the test below covers keeping unpublished ones.
const updateReadme = (text, repos, now, options = { keepUnpublished: false }) => updateReadmeWith(text, repos, now, options);

const readme = [
  "# Portfolio", "", "## 公開リポジトリ", "",
  "<!-- BEGIN AUTO:PUBLIC_REPOSITORIES -->", "<!-- END AUTO:PUBLIC_REPOSITORIES -->",
  "", "Other README content", "",
].join("\n");

function repo(name, fields = {}) {
  return { name, owner: { login: "marc2825" }, visibility: "public", private: false, ...fields };
}

// Category names, summaries and their order are edited freely in the script, so read them from there.
const markdown = text => text.replace(/[\\`*_\[\]~]/g, "\\$&");
const curated = categories.flatMap(({ title, summaries }) => Object.entries(summaries).map(([name, summary]) => ({ title, name, summary })));
const [sample] = curated;
const entry = ({ name, summary }, status = "") => `- [${markdown(name)}](https://github.com/marc2825/${name})${status} — ${markdown(summary)}\n`;

test("lists owned public repositories without forks and only advances the date for a changed list", () => {
  const repositories = [
    repo(sample.name),
    repo("new-blender-addon", { topics: ["blender"], description: "Viewport tool" }),
    repo("private", { private: true, visibility: "private" }),
    repo("not-mine", { owner: { login: "other-user" } }),
    repo("forked-tool", { fork: true }),
  ];
  const first = updateReadme(readme, repositories, new Date("2026-11-17T16:05:00Z"));
  assert.match(first, /^# Portfolio\n\n## 公開リポジトリ\n\n/);
  assert.ok(first.endsWith("\n\nOther README content\n"));
  assert.match(first, /最終更新：2026-11-18 01:05 JST/);
  assert.ok(first.includes(`### ${sample.title}\n\n${entry(sample)}`));
  const blender = categories.find(category => category.topics.includes("blender"));
  assert.ok(first.includes(`### ${blender.title}\n\n- [new-blender-addon]`));
  assert.match(first, /- \[new-blender-addon\].* — 要約未登録$/m);
  assert.doesNotMatch(first, /private|not-mine|forked-tool|Viewport tool/);
  assert.deepEqual(findMissingSummaries(repositories), ["new-blender-addon"]);

  const later = new Date("2026-11-25T00:23:00Z");
  assert.equal(updateReadme(first, repositories.toReversed(), later), first);
  const automaticLabel = first.replace("最終更新：", "最終更新（自動）：");
  assert.equal(updateReadme(automaticLabel, repositories, later), automaticLabel);
  assert.match(updateReadme(automaticLabel, [repo(sample.name)], later), /最終更新（自動）：2026-11-25 09:23 JST/);
  const second = updateReadme(first, [repo("new-project", { description: "画像の[整理]ツール" })], later);
  assert.match(second, /最終更新：2026-11-25 09:23 JST/);
  assert.match(second, /### 未分類\n\n- \[new-project\].*画像の\\\[整理\\\]ツール/);
  assert.ok(!second.includes(entry(sample)) && !second.includes("new-blender-addon"));
  assert.throws(() => updateReadme("# Missing markers", repositories), /exactly one pair/);
});

test("keeps README summaries Japanese and files hard-to-place repositories as uncategorized", () => {
  const repositories = [
    repo(sample.name, { description: "An English description" }),
    repo("english-only", { description: "A tool written up in English" }),
    repo("no-description"),
    repo("japanese_desc", { description: "日本語の説明" }),
  ];
  const list = updateReadme(readme, repositories, new Date("2026-11-19T00:00:00Z"));
  assert.ok(list.includes(`### ${sample.title}\n\n${entry(sample)}`));
  assert.match(list, /### 未分類\n\n- \[english-only\]/);
  assert.match(list, /- \[english-only\].* — 要約未登録\n/);
  assert.match(list, /- \[no-description\].* — 要約未登録\n/);
  assert.match(list, /- \[japanese\\_desc\].* — 日本語の説明\n/);
  assert.doesNotMatch(list, /An English description|written up in English/);
  assert.deepEqual(findMissingSummaries(repositories), ["english-only", "no-description"]);
});

test("lists categories and curated repositories in their defined order, then others by topic", () => {
  const topical = categories.flatMap(({ topics }, index) => topics.length ? [repo(`a-topic-${index}`, { topics: [topics[0]] })] : []);
  const list = updateReadme(readme, [...topical, ...curated.map(({ name }) => repo(name)).reverse()], new Date("2026-11-25T00:00:00Z"));
  const order = [...list.matchAll(/^(?:### (.+)|- \[([^\]]+)\])/gm)].map(match => match[1] ?? match[2]);
  assert.deepEqual(order, categories.flatMap(({ title, topics, summaries }, index) =>
    [title, ...Object.keys(summaries).map(markdown), ...(topics.length ? [`a-topic-${index}`] : [])]));
});

test("keeps curated repositories that are no longer public, marked 非公開, until turned off", () => {
  const hidden = curated.slice(1);
  const repositories = [repo(sample.name), repo(hidden[0].name, { private: true, visibility: "private" })];
  const kept = updateReadmeWith(readme, repositories, new Date("2027-01-01T00:00:00Z"), { keepUnpublished: true });
  assert.ok(kept.includes(entry(sample)));
  for (const item of hidden) assert.ok(kept.includes(entry(item, "（非公開）")), item.name);
  const dropped = updateReadmeWith(readme, repositories, new Date("2027-01-01T00:00:00Z"), { keepUnpublished: false });
  assert.ok(dropped.includes(entry(sample)));
  for (const item of hidden) assert.ok(!dropped.includes(`[${markdown(item.name)}]`), item.name);
});

test("the keep-unpublished switch reads on/off values and otherwise uses the default", () => {
  for (const value of ["false", "0", "off", " OFF "]) assert.equal(keepUnpublishedRepos(value), false);
  for (const value of ["true", "1", "on", "yes"]) assert.equal(keepUnpublishedRepos(value), true);
  assert.equal(keepUnpublishedRepos(""), keepUnpublishedRepos("maybe"));
});

test("authenticates API requests only when a token is available", async () => {
  const seen = [];
  const request = async (_url, options) => {
    seen.push(options.headers.Authorization);
    return Response.json([]);
  };
  await fetchPublicRepos(request, "test-token");
  await fetchPublicRepos(request, "");
  assert.deepEqual(seen, ["Bearer test-token", undefined]);
});

test("fetches every page and fails without returning partial data on an API error", async () => {
  const requests = [];
  const firstPage = Array.from({ length: 100 }, (_, i) => repo(`project-${i}`));
  const result = await fetchPublicRepos(async url => {
    requests.push(url.searchParams.get("page"));
    assert.equal(url.pathname, "/users/marc2825/repos");
    assert.equal(url.searchParams.get("type"), "owner");
    return Response.json(requests.length === 1 ? firstPage : [repo("last-project")]);
  });
  assert.deepEqual(requests, ["1", "2"]);
  assert.equal(result.length, 101);
  assert.equal(result.at(-1).name, "last-project");
  await assert.rejects(fetchPublicRepos(async url => url.searchParams.get("page") === "1"
    ? Response.json(firstPage)
    : new Response(null, { status: 503 })), /HTTP 503/);
});
