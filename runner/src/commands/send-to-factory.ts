import { randomBytes } from "node:crypto";
import { isStoppedStatus, type ChatAttachment, type ChatDoc, type ChatTurn, type InboxEnvelope, type ProposedSpec } from "@bsf/shared";
import type { GitHub } from "../lib/github.js";
import { basename } from "node:path";
import { classifyAttachment } from "../chat/chief-of-staff.js";
import { deleteInboxRef } from "../live/live-publisher.js";
import type { FactoryStore } from "../state/store.js";
import { normalizeDashboardUrl } from "../work/pr-body.js";

/** The longest a plan or the notes about it may be. A plan is a page, not a transcript. */
const MAX_TEXT = 20_000;
const MAX_TITLE = 120;
/** The same limits the dashboard puts on what a person attaches to a chat message. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_TOTAL_BYTES = 25 * 1024 * 1024;

/** A file the person's local agent worked on, to be handed to the factory along with the plan. */
export interface SentFile {
  readonly name: string;
  readonly bytes: Buffer;
}

/** True when the bytes are plain text, so they can be read for a credential. */
function looksLikeText(bytes: Buffer): boolean {
  const head = bytes.subarray(0, 8192);
  return !head.includes(0) && Buffer.from(head.toString("utf8"), "utf8").length >= head.length - 3;
}

function fileNameOf(name: string): string {
  return basename(name).replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+/, "") || "file";
}

/**
 * Shapes that only a credential has. A plan is saved in the repository (as an
 * issue and in the factory's records), so one that holds a key is refused
 * before anything is written.
 */
const SECRET_SHAPES: readonly { readonly label: string; readonly re: RegExp }[] = [
  { label: "a private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "a payment key", re: /\b(?:sk|pk|rk)_live_[A-Za-z0-9]{8,}/ },
  { label: "a cloud access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "a GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/ },
  { label: "an AI provider key", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/ },
  { label: "a chat app token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
];

/** The name of the first credential-shaped thing in the text, or null. */
export function findSecretShape(text: string): string | null {
  for (const { label, re } of SECRET_SHAPES) if (re.test(text)) return label;
  return null;
}

const randomId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${randomBytes(3).toString("hex")}`;

/** Where the person sees the request: its chat on the dashboard. */
export function chatLink(dashboardUrl: string | undefined, repo: string, chatId: string): string {
  return `${normalizeDashboardUrl(dashboardUrl)}/chat/?repo=${encodeURIComponent(repo)}&id=${encodeURIComponent(chatId)}`;
}

export interface SendToFactoryOptions {
  readonly gh: GitHub;
  readonly store: FactoryStore;
  /** A short name for the work, as it will show on the dashboard. */
  readonly title: string;
  /** The plan: goal, what changes, and how we will know it worked. */
  readonly specMarkdown: string;
  /** What was talked through to reach the plan. It becomes the first message of the chat. */
  readonly context?: string;
  /** Two builders race and the better result goes forward. */
  readonly race?: boolean;
  /** Any files to hand over with the plan. They are saved with the chat and given to the builder as material. */
  readonly files?: readonly SentFile[];
  readonly actor: string;
  readonly dashboardUrl?: string;
}

export type SendToFactoryResult =
  | { readonly status: "sent"; readonly chatId: string; readonly url: string }
  | { readonly status: "already"; readonly chatId: string; readonly url: string };

/**
 * Hands an approved plan to the factory exactly as the dashboard's Approve & Start does:
 * the plan goes in the inbox as an `approve` message, and the chat workflow is started to
 * act on it. It also saves a chat first, so the dashboard shows where the idea came from.
 * It uses the person's own GitHub sign-in, so it can do nothing the dashboard could not.
 *
 * Product work only: it is the one kind of work a person's local agent hands over.
 * Sending the same title twice while it is still open answers "already" instead of
 * queueing it again, so a retry after a dropped connection is safe.
 */
export async function sendToFactory(opts: SendToFactoryOptions): Promise<SendToFactoryResult> {
  const title = opts.title.replace(/\s+/g, " ").trim();
  const spec = opts.specMarkdown.trim();
  const context = (opts.context ?? "").trim();
  if (title === "") throw new Error("Give the work a short title.");
  if (title.length > MAX_TITLE) throw new Error(`The title is too long (${title.length} characters). Keep it under ${MAX_TITLE}.`);
  if (spec === "") throw new Error("The plan is empty. Write what should change and how we will know it worked.");
  if (spec.length > MAX_TEXT || context.length > MAX_TEXT) throw new Error(`The plan and the notes must each be under ${MAX_TEXT} characters.`);
  const leaked = findSecretShape(`${title}\n${spec}\n${context}`);
  if (leaked !== null) {
    throw new Error(`The plan looks like it contains ${leaked}. Plans are saved on GitHub, so take it out and send it again.`);
  }

  const files = opts.files ?? [];
  let total = 0;
  for (const f of files) {
    if (f.bytes.length > MAX_FILE_BYTES) throw new Error(`${f.name} is larger than 10 MB. Send a smaller file, or the part of it the work needs.`);
    total += f.bytes.length;
    if (total > MAX_FILES_TOTAL_BYTES) throw new Error("The files add up to more than 25 MB. Send fewer, or smaller ones.");
    // Files are saved on GitHub, so a readable one that holds a credential is refused, the same as the plan is.
    const leakedInFile = looksLikeText(f.bytes) ? findSecretShape(f.bytes.toString("utf8")) : null;
    if (leakedInFile !== null) throw new Error(`${f.name} looks like it contains ${leakedInFile}. Files are saved on GitHub, so take it out and send it again.`);
  }

  const state = await opts.store.readState();
  const open = state.open_items.find((i) => !isStoppedStatus(i.status) && i.title.toLowerCase() === title.toLowerCase());
  if (open?.chat_id) {
    return { status: "already", chatId: open.chat_id, url: chatLink(opts.dashboardUrl, opts.gh.repo, open.chat_id) };
  }

  const now = new Date().toISOString();
  const chatId = randomId("chat");
  const proposed: ProposedSpec = { version: 1, pipeline: "product_work", title, spec_markdown: spec, candidates: opts.race ? 2 : 1 };
  const firstTurnId = randomId("t");
  const attachments: ChatAttachment[] = files.map((f) => {
    const meta = classifyAttachment(f.name);
    return { name: basename(f.name), mime: meta.mime, size: f.bytes.length, path: `chats/${chatId}/uploads/${firstTurnId}/${fileNameOf(f.name)}`, kind: meta.kind };
  });
  if (files.length > 0) {
    await opts.store.uploadMediaFiles(files.map((f, i) => ({ path: attachments[i]!.path, bytes: f.bytes })), `chat-upload: ${chatId}/${firstTurnId}`);
  }
  const turns: ChatTurn[] = [
    {
      id: firstTurnId, role: "user", actor: opts.actor, at: now,
      ...(attachments.length > 0 ? { attachments } : {}),
      text: context === ""
        ? "I planned this on my computer with my local coding agent."
        : `I talked this through on my computer with my local coding agent:\n\n${context}`,
    },
    {
      id: randomId("t"), role: "assistant", actor: "local-agent", at: now,
      text: "This is the plan from that session. It is approved, so it is going to the factory now.",
      proposed_spec: proposed,
    },
  ];
  const chat: ChatDoc = { schema: "chat/1", id: chatId, title, issue: null, created_at: now, updated_at: now, spent_usd: 0, turns };
  await opts.store.saveChat(chat);

  const inboxId = randomId("inb");
  const envelope: InboxEnvelope = { id: inboxId, kind: "approve", chat_id: chatId, spec: proposed, actor: opts.actor, at: now };
  const base = `repos/${opts.gh.repo}`;
  const blob = await opts.gh.send<{ sha: string }>("POST", `${base}/git/blobs`, { content: `${JSON.stringify(envelope, null, 2)}\n`, encoding: "utf-8" });
  const tree = await opts.gh.send<{ sha: string }>("POST", `${base}/git/trees`, { tree: [{ path: "envelope.json", mode: "100644", type: "blob", sha: blob.sha }] });
  const commit = await opts.gh.send<{ sha: string }>("POST", `${base}/git/commits`, { message: "inbox: approve", tree: tree.sha, parents: [] });
  const ref = `refs/factory/inbox/${inboxId}`;
  await opts.gh.send("POST", `${base}/git/refs`, { ref, sha: commit.sha });

  try {
    const repoInfo = await opts.gh.get<{ default_branch: string }>(base);
    await opts.gh.send("POST", `${base}/actions/workflows/factory-chat.yml/dispatches`, {
      ref: repoInfo.default_branch,
      inputs: { mode: "approve", chat_id: chatId, inbox_id: inboxId },
    });
  } catch (err) {
    // Nothing was started, so nothing may be left waiting in the inbox to start later by surprise.
    await deleteInboxRef(opts.gh, ref);
    throw err;
  }
  return { status: "sent", chatId, url: chatLink(opts.dashboardUrl, opts.gh.repo, chatId) };
}
