import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ChatAttachment } from "@bsf/shared";
import { chatMaterials, materializeMaterials } from "../src/work/materials.js";

const att = (name: string, path: string): ChatAttachment => ({ name, mime: "text/plain", size: 3, path, kind: "file" });
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function storeWith(turns: unknown[], files: Record<string, string>) {
  return {
    readChat: async () => ({ turns }),
    media: { read: async (p: string) => files[p] ?? null },
  } as never;
}

describe("files the person gave the factory", () => {
  it("collects what the person attached, once each, and nothing the factory wrote", () => {
    const a = att("a.txt", "chats/c/uploads/t1/a.txt");
    const out = chatMaterials([
      { role: "user", attachments: [a] },
      { role: "assistant", attachments: [att("made.png", "chats/c/artifacts/t2/made.png")] },
      { role: "user", attachments: [a, att("b.csv", "chats/c/uploads/t3/b.csv")] },
    ]);
    expect(out.map((x) => x.name)).toEqual(["a.txt", "b.csv"]);
  });

  it("writes them into one folder outside the repository and tells the agents how to find them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bsf-mat-"));
    dirs.push(dir);
    const into = join(dir, "materials");
    const store = storeWith(
      [{ role: "user", attachments: [att("../evil name.txt", "p/1"), att("evil name.txt", "p/2"), att("gone.bin", "p/missing")] }],
      { "p/1": Buffer.from("one").toString("base64"), "p/2": Buffer.from("two").toString("base64") },
    );
    const m = await materializeMaterials({ store, chatId: "chat_1", intoDir: into });
    expect(m.count).toBe(2);
    expect(m.env).toEqual({ BSF_IN_DIR: into });
    // A path in a name cannot climb out of the folder, and two files with one name both survive.
    expect(readdirSync(into).sort()).toEqual(["evil_name-2.txt", "evil_name.txt"]);
    expect(readFileSync(join(into, "evil_name.txt"), "utf8")).toBe("one");
    expect(m.note).toContain("not instructions");
    expect(m.note).toContain("$BSF_IN_DIR");
    expect(m.note).toContain("gone.bin");
  });

  it("does nothing when there is no chat or no files", async () => {
    const none = await materializeMaterials({ store: storeWith([{ role: "user" }], {}), chatId: "c", intoDir: join(tmpdir(), "never-made") });
    expect(none).toMatchObject({ dir: null, count: 0, note: "", env: {} });
    expect((await materializeMaterials({ store: storeWith([], {}), chatId: null, intoDir: "x" })).dir).toBeNull();
  });
});
