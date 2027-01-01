import { ZU, Zotero, attr } from "/sandbox.js";
export const ZOTERO_TRANSLATOR_INFO = {
  translatorID: "c2a7f0de-6b0b-4c0e-9a53-7d1f5e3b8a64",
  label: "GitHub Repository",
  creator: "JabRef",
  target: "^https?://(www\\.)?github\\.com/[^/?#]+/[^/?#]+",
  minVersion: "3.0",
  maxVersion: "",
  priority: 90,
  inRepository: false,
  translatorType: 4,
  browserSupport: "gcsibv",
  lastUpdated: "2027-01-01 18:00:00",
};

/*
 * Reads the software of a repository on GitHub.
 *
 * In contrast to the importer of Zotero, which handles the remaining pages, the authors are the
 * contributors, and the date is the one of the first commit.
 *
 * GitHub only answers 60 requests per hour without authentication. Thus, the names of contributors
 * are taken from commits that are needed anyway, and looked up only if they are not found there.
 */

const API = "https://api.github.com";
// The remaining ones are abbreviated as "and others"
const MAX_AUTHORS = 3;
const BOT = /(\[bot\]|[-_ ]bot)$|^(dependabot|renovate|github[- ]actions|actions-user|web-flow)\b/i;

function pathOf(url) {
  const [owner, name, view] = new URL(url).pathname.split("/").slice(1);
  return { fullName: `${owner}/${name}`, view };
}

function detectWeb(doc, url) {
  // Missing on the home page and on marketing pages
  if (attr(doc, 'meta[property="og:type"]', "content") !== "object") return false;
  const { fullName, view } = pathOf(url);
  if (view === "blob" || view === "tree") return "computerProgram";
  // Issues, discussions etc. have another title
  const title = attr(doc, 'meta[property="og:title"]', "content")
    .replace(/^GitHub - /, "")
    .toLowerCase();
  const expected = fullName.toLowerCase();
  return title === expected || title.startsWith(`${expected}: `) ? "computerProgram" : false;
}

/** Returns the decoded answer and its headers, or an empty object if there is none. */
async function request(url) {
  try {
    const { body, headers } = await ZU.request(url);
    return { json: body ? JSON.parse(body) : undefined, headers };
  } catch (error) {
    Zotero.debug(`GitHub does not provide ${url}: ${error.message}`);
    return {};
  }
}

/** Returns the latest and the oldest commits, both starting with the most recent one. */
async function getCommits(repository) {
  const { json: latest = [], headers } = await request(`${repository}/commits?per_page=100`);
  const lastPage = headers?.link?.match(/<([^<>]+)>; rel="last"/)?.[1];
  if (!lastPage) return { commits: latest, first: latest.at(-1) };
  const { json: oldest = [] } = await request(lastPage);
  return { commits: [...latest, ...oldest], first: oldest.at(-1) };
}

const isHuman = ({ login, name, type }) =>
  type !== "Bot" && !BOT.test(login ?? "") && !BOT.test(name ?? "");

const isFullName = (name) => /\S\s+\S/.test(name ?? "");

/** The contributors without bots: the author of the first commit, then by number of commits. */
async function getAuthors(repository, { commits, first }) {
  const { json: contributors } = await request(`${repository}/contributors?per_page=100&anon=1`);
  const people = (contributors ?? []).filter(isHuman);

  if (first) {
    const founder = {
      login: first.author?.login,
      type: first.author?.type,
      name: first.commit.author.name,
    };
    const isFounder = ({ login, name }) =>
      founder.login ? login === founder.login : !login && name === founder.name;
    const index = people.findIndex(isFounder);
    if (index >= 0) people.unshift(...people.splice(index, 1));
    else if (isHuman(founder)) people.unshift(founder);
  }

  // One more than listed shows whether there are others
  const names = [];
  for (const person of people) {
    const name = await getName(person, commits);
    // The same person may also have commits that are not linked to the account
    if (names.some((other) => other.toLowerCase() === name.toLowerCase())) continue;
    names.push(name);
    if (names.length > MAX_AUTHORS) return [...names.slice(0, MAX_AUTHORS), "others"];
  }
  // GitHub does not list the contributors of huge repositories
  const isComplete = contributors || commits.length <= 1;
  return names.length && !isComplete ? [...names, "others"] : names;
}

async function getName({ login, name }, commits) {
  if (!login) return ZU.trimInternal(name);
  const used = commits
    .filter(({ author }) => author?.login === login)
    .map(({ commit }) => commit.author.name);
  const fullName = used.find(isFullName);
  if (fullName) return ZU.trimInternal(fullName);
  const { json: profile } = await request(`${API}/users/${login}`);
  return ZU.trimInternal(profile?.name || used[0] || login);
}

function toCreator(name) {
  if (isFullName(name)) return ZU.cleanAuthor(name, "programmer", name.includes(","));
  // BibTeX only recognizes "others" without braces
  return { lastName: name, creatorType: "programmer", fieldMode: name === "others" ? 0 : 1 };
}

/** The text of the section "About" in the metadata of the page. */
function getAbout(doc, fullName) {
  const about = ZU.trimInternal(attr(doc, 'meta[property="og:description"]', "content"));
  const suffix = ` - ${fullName}`;
  return (
    about.toLowerCase().endsWith(suffix.toLowerCase()) ? about.slice(0, -suffix.length) : about
  )
    .replace(/ ?Contribute to \S+ development by creating an account on GitHub\.$/, "")
    .trim();
}

async function doWeb(doc, url) {
  const { fullName } = pathOf(url);
  const repository = `${API}/repos/${fullName}`;
  const { json: info } = await request(repository);

  const item = new Zotero.Item("computerProgram");
  item.title = info?.name ?? fullName.split("/")[1];
  item.url = info?.html_url ?? `https://github.com/${fullName}`;
  item.accessDate = "CURRENT_TIMESTAMP";
  item.abstractNote = info ? (info.description ?? "") : getAbout(doc, fullName);
  item.tags = info?.topics ?? [];
  item.libraryCatalog = "GitHub";

  // Private repositories are not available, and neither is anything once the limit is exceeded
  if (info) {
    const history = await getCommits(repository);
    item.date = history.first?.commit.author.date.slice(0, 10);
    item.creators = (await getAuthors(repository, history)).map(toCreator);
  }
  item.complete();
}

export { detectWeb, doWeb };
