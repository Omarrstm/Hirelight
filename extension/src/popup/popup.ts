// The popup: connect (paste a token) -> read the current tab once -> edit -> save.
import type { Extracted, Source } from "../extract/index";
import { saveJob, TOKEN_RE, type JobFields } from "./api";

declare const __HIRELIGHT_URL__: string; // set by build.mjs
const BASE = __HIRELIGHT_URL__;
const TOKEN_KEY = "token";
const MAX_POST = 20_000;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);

function show(view: "connect" | "form" | "done") {
  for (const v of ["connect", "form", "done"]) $(`view-${v}`).hidden = v !== view;
  $("disconnect").hidden = view === "connect";
}

function setError(id: string, message: string | null) {
  const el = $(id);
  el.textContent = message ?? "";
  el.hidden = !message;
}

const openTab = (url: string) => chrome.tabs.create({ url });

// ---------- token ----------

async function getToken(): Promise<string | null> {
  const got = await chrome.storage.local.get(TOKEN_KEY);
  const t = got[TOKEN_KEY];
  return typeof t === "string" && TOKEN_RE.test(t) ? t : null;
}

function showConnect(message: string | null = null) {
  show("connect");
  setError("connect-error", message);
  input("token").value = "";
  input("token").focus();
}

$("open-settings").addEventListener("click", () => openTab(`${BASE}/dashboard/settings`));

$("connect-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const t = input("token").value.trim();
  if (!TOKEN_RE.test(t)) {
    setError("connect-error", "That doesn't look like a Hirelight token. It starts with hle_ and is 47 characters long.");
    return;
  }
  await chrome.storage.local.set({ [TOKEN_KEY]: t });
  setError("connect-error", null);
  void startForm();
});

$("disconnect").addEventListener("click", async () => {
  await chrome.storage.local.remove(TOKEN_KEY);
  showConnect();
});

// ---------- reading the page ----------

const SOURCE_NOTE: Record<Source, string> = {
  selection: "Using the text you selected on the page.",
  linkedin: "Read from this LinkedIn job. Check the fields before saving.",
  structured: "Read from this page's job details. Check the fields before saving.",
  page: "Couldn't find a job layout here, so this is the page's main text. Tip: select the job description on the page first, then open Hirelight again.",
};

async function readCurrentTab(): Promise<{ data: Partial<Extracted>; note: string; warn: boolean }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const fallback = { title: tab?.title ?? "", url: /^https?:/.test(tab?.url ?? "") ? tab!.url! : "" };
  if (!tab?.id || !fallback.url) {
    return { data: fallback, note: "Chrome doesn't let extensions read this kind of page. You can still fill in the fields.", warn: true };
  }
  try {
    // activeTab: access to THIS tab only, granted by the click that opened the popup.
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["extract.js"] });
    const data = res?.result as Extracted | undefined;
    if (!data) throw new Error("no result");
    let note = SOURCE_NOTE[data.source];
    if (data.truncated) note += " The description was longer than 20,000 characters, so it was shortened.";
    return { data, note, warn: data.source === "page" || data.truncated };
  } catch {
    return { data: fallback, note: "Couldn't read this page. You can still fill in the fields.", warn: true };
  }
}

function updateCount() {
  const n = $<HTMLTextAreaElement>("f-post").value.length;
  $("count").textContent = `${n.toLocaleString("en")} / ${MAX_POST.toLocaleString("en")}`;
}
$("f-post").addEventListener("input", updateCount);

async function startForm() {
  show("form");
  $("loading").hidden = false;
  $("job-form").hidden = true;

  const { data, note, warn } = await readCurrentTab();
  input("f-title").value = data.title ?? "";
  input("f-company").value = data.company ?? "";
  input("f-location").value = data.location ?? "";
  input("f-url").value = data.url ?? "";
  $<HTMLTextAreaElement>("f-post").value = data.post_text ?? "";
  updateCount();
  const noteEl = $("note");
  noteEl.textContent = note;
  noteEl.classList.toggle("warn", warn);
  noteEl.hidden = false;

  $("loading").hidden = true;
  $("job-form").hidden = false;
  input("f-title").focus();
}

// ---------- saving ----------

function fields(): JobFields {
  return {
    title: input("f-title").value.trim(),
    company: input("f-company").value.trim(),
    location: input("f-location").value.trim(),
    url: input("f-url").value.trim(),
    post_text: $<HTMLTextAreaElement>("f-post").value.trim(),
  };
}

let trackerUrl = `${BASE}/dashboard/tracker`;
$("open-tracker").addEventListener("click", () => openTab(trackerUrl));

function showDone(kind: "created" | "duplicate", url: string) {
  trackerUrl = url;
  const dup = kind === "duplicate";
  $("done-icon").textContent = dup ? "i" : "✓";
  $("done-icon").classList.toggle("info", dup);
  $("done-title").textContent = dup ? "Already in your tracker" : "Saved to your tracker";
  $("done-text").textContent = dup ? "You saved this job before, so nothing was added." : "It's in the Saved column.";
  show("done");
  $("open-tracker").focus();
}

$("job-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = fields();
  input("f-title").removeAttribute("aria-invalid");
  input("f-url").removeAttribute("aria-invalid");
  if (!f.title) {
    input("f-title").setAttribute("aria-invalid", "true");
    setError("form-error", "Add a job title.");
    return;
  }
  if (!/^https?:\/\//i.test(f.url)) {
    input("f-url").setAttribute("aria-invalid", "true");
    setError("form-error", "Add the job's link, starting with https://");
    return;
  }

  const token = await getToken();
  if (!token) return showConnect();

  setError("form-error", null);
  const button = $<HTMLButtonElement>("save");
  button.disabled = true;
  button.textContent = "Saving…";
  const res = await saveJob(BASE, token, f);
  button.disabled = false;
  button.textContent = "Save to tracker";

  switch (res.kind) {
    case "created":
    case "duplicate":
      return showDone(res.kind, res.trackerUrl);
    case "invalid_token":
      await chrome.storage.local.remove(TOKEN_KEY);
      return showConnect("This token was revoked or isn't valid. Create a new one in Hirelight settings.");
    default:
      setError("form-error", res.message);
  }
});

// ---------- start ----------
void (async () => {
  if (await getToken()) void startForm();
  else showConnect();
})();
